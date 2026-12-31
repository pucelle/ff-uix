import {ResizeWatcher, sleep} from 'ff-kit'
import {getRowElement, locateVisibleIndex} from './index-locator'
import {DirectionalOverflowAccessor} from './directional-overflow-accessor'
import {DOMEvents, barrierDOMReading, barrierDOMWriting} from 'lupos'
import {Component, IN_SSR} from 'lupos.html'
import {MeasurementBase, MeasurementOptions} from './base-measurement'


/** Represents the elements and callbacks shared by both renderers. */
export interface RendererOptions extends MeasurementOptions {

	/** The component that schedules rendering. */
	context: Component

	/** Updates the mounted rows. */
	updateCallback: () => void

	/** Fires after alignment and spacer updates. */
	onAfterMeasured: () => void
}


/** Represents a row to render and the edge to align when a jump is necessary. */
interface RenderRequest {

	/** The zero-based row index in the full list. */
	index: number

	/** Latest `alignDirection` property has changed and need to be applied. */
	alignDirection: 'start' | 'end'

	/**
	 * If is `true`, will try to persist current scroll position,
	 * by adjusting `startIndex` or `endIndex`.
	 */
	tryPersistContinuous: boolean
}


/** Represents a mounted row whose offset should survive the next layout. */
interface RowAnchor {

	/** The row index in the full data set that should re-anchor at. */
	index: number

	/** Offset relative to scroller. */
	offset: number
}


/** Identifies the origin of the current scroll event. */
enum ScrollState {
	None,
	SetManually,
	FromInteraction,
}


/**
 * What a visible renderer do:
 *
 * When initialize or update from applying start index:
 * - Update indices.
 * - Update spacer height and scroll position.
 * - Cause scroll event dispatched
 *
 * When scrolling up or down / left or right:
 * - Validate spacer intersection ratio and adjust `startIndex`
 *   or `endIndex` a little if not fully covered.
 */
export abstract class RendererBase {

	/** The scroll container. */
	readonly scroller: HTMLElement

	/** The positioned content, which may wrap the repeat. */
	readonly slider: HTMLElement

	/** The parent of the rendered rows. */
	readonly repeat: HTMLElement

	/** The component that schedules rendering. */
	readonly context: Component

	/** Help to get and set based on overflow direction. */
	readonly doa: DirectionalOverflowAccessor

	/** The trailing or full-list spacer, absent during SSR and in follower mode. */
	readonly spacer: HTMLElement | null

	/** Do rendered items measurement. */
	abstract readonly measurement: MeasurementBase

	/** Updates the mounted rows. */
	private readonly updateCallback: () => void

	/** Notifies the component after the window settles. */
	private readonly onAfterMeasured: () => void

	/**
	 * How many pixels to reserve to reduce update frequency when scrolling.
	 * Normally it should be at least 200.
	 */
	reservedPixels = 200

	/**
	 * How many items to reserve to render each time.
	 * It should be at least `1`.
	 */
	reservedCount = 1

	/** Total data count. */
	dataCount = 0

	/** The slider edge anchored during the latest update. */
	alignDirection: 'start' | 'end' = 'start'

	/**
	 * The start index of the first item in the whole data.
	 * Readonly outside.
	 */
	startIndex = 0

	/**
	 * The end slicing index of the live data.
	 * Readonly outside.
	 */
	endIndex = 0

	/** The most recent row requested before the next update. */
	private pendingRequest: RenderRequest | null = null

	/** Whether connected. */
	protected connected: boolean = false

	/** If slider size updating come from own updating, prevent it. */
	protected throttlingSliderSizeUpdate: boolean = true

	/** Whether new data or settings must be rendered even if the viewport is covered. */
	private needsRender = true

	/** Need to check coverage and do update. */
	protected needToCheckCoverage: boolean = false

	/** Whether another renderer controls the scroll offset. */
	readonly asFollower: boolean

	/** If need to align element in same position. */
	protected anchor: RowAnchor | null = null

	/** Resolved after scroller size read. */
	protected readScrollerSizePromise: Promise<void> | null = null

	/** Scroll state to identify whether scrolling come from user interaction. */
	private scrollState: ScrollState = ScrollState.None

	constructor(options: RendererOptions, spacer: HTMLElement | null, asFollower = false) {
		this.scroller = options.scroller
		this.slider = options.slider
		this.repeat = options.repeat
		this.context = options.context
		this.doa = options.doa
		this.updateCallback = options.updateCallback
		this.onAfterMeasured = options.onAfterMeasured
		this.spacer = spacer
		this.asFollower = asFollower
	}

	/**
	 * Call it to notify has just set scrolled.
	 * So we can know whether scroll event come from setting scroll value.
	 */
	protected async justSetScrolled() {
		this.scrollState = ScrollState.SetManually

		// Larger than one frame time always.
		await sleep(50)

		if (this.scrollState === ScrollState.SetManually) {
			this.scrollState = ScrollState.None
		}
	}

	/** Requests a row for the next render, optionally retaining the current viewport. */
	setRenderIndex(index: number, alignDirection: 'start' | 'end' = 'start', tryPersistContinuous = false) {
		this.pendingRequest = {index, alignDirection, tryPersistContinuous}
	}

	/**
	 * Locate start or after end index at which the item is visible in viewport.
	 * Note it's returned index can be `0~list.length`.
	 * Must after update complete.
	 */
	locateVisibleIndex(direction: 'start' | 'end', minimumRatio: number = 0): number {
		let visibleIndex = locateVisibleIndex(
			this.repeat.children,
			this.scroller,
			this.doa,
			direction,
			minimumRatio
		)

		return visibleIndex + this.startIndex
	}

	/** After component that use this renderer get connected. */
	connect() {
		if (this.connected) {
			return
		}

		this.connected = true
		this.needsRender = true

		if (!IN_SSR) {
			DOMEvents.on(this.scroller, 'scroll', this.onScrollerScroll, this, {passive: true})
			ResizeWatcher.watch(this.slider, this.onSliderSizeUpdated, this)

			this.initScrollerSize()
		}
	}

	/** After component that use this renderer will get disconnected. */
	disconnect() {
		if (!this.connected) {
			return
		}

		this.connected = false
		this.anchor = null

		if (!IN_SSR) {
			DOMEvents.off(this.scroller, 'scroll', this.onScrollerScroll, this)
			ResizeWatcher.unwatch(this.slider, this.onSliderSizeUpdated, this)
			this.disposeScrollerSize()
		}
	}

	/** To initialize scroller size. */
	protected initScrollerSize() {
		this.readScrollerSizePromise = this.readScrollerSize()
		ResizeWatcher.watch(this.scroller, this.readScrollerSize, this)
	}

	/** Dispose watching scroller size. */
	protected disposeScrollerSize() {
		this.readScrollerSizePromise = null
		ResizeWatcher.unwatch(this.scroller, this.readScrollerSize, this)
	}

	/** On scroller scroll event. */
	protected onScrollerScroll() {
		if (this.scrollState !== ScrollState.SetManually) {
			this.scrollState = ScrollState.FromInteraction
		}

		this.willCheckCoverage()
	}

	/** Read new scroller size. */
	protected async readScrollerSize() {
		let previousSize = this.measurement.scrollerSize

		await this.measurement.readScrollerSize()
		this.readScrollerSizePromise = null

		// A popup can grow from zero height after its first rows are rendered.
		if (this.connected && this.endIndex > this.startIndex && this.measurement.scrollerSize > previousSize) {
			this.willCheckCoverage()
		}
	}

	/**
	 * When slider size updated,
	 * it should either ignore if update come from inside,
	 * or check coverage and re-measure item-size if update come from outside.
	 */
	protected async onSliderSizeUpdated(entry: ResizeObserverEntry) {
		let {width, height} = entry.contentRect
		if (!this.connected || this.throttlingSliderSizeUpdate || width <= 0 || height <= 0) {
			return
		}

		this.measurement.breakContinuousRenderRange()
		await this.measureRenderedRange(false)
		if (this.connected) {
			this.willCheckCoverage()
		}
	}

	/**
	 * Calls `updateCallback`.
	 * If `callImmediately`, no need to wait.
	 */
	protected async updateRendering(callImmediately: boolean) {
		if (!callImmediately) {
			await barrierDOMWriting()

			// Because we update parent and self in serialization,
			// Parent updating will cause child disconnect even child is in updating.
			// So need to check `connected` every time after `barrierDOMWriting`.
			if (!this.connected) {
				return
			}
		}

		this.throttlingSliderSizeUpdate = true

		sleep(0).then(() => {
			this.throttlingSliderSizeUpdate = false
		})

		this.updateCallback()
	}

	/** Schedules a row update that takes precedence over scroll and resize checks. */
	requestRender() {
		this.needsRender = true
		this.context.willUpdate()
	}

	/**
	 * Update from applying start index or just update data.
	 * Note currently it inside a update queue, so should call
	 * update callback as soon as possible.
	 */
	async update() {

		// When in SSR env, update indices and update immediately.
		if (IN_SSR) {
			this.setIndices(this.pendingRequest?.index ?? 0)
			await this.updateRendering(true)
			return
		}

		// Must wait for scroller size read.
		if (this.readScrollerSizePromise) {
			await this.readScrollerSizePromise
		}

		if (!this.connected) {
			return
		}

		// A reused slider or spacer can retain its position from a different scroller.
		if (this.endIndex === 0) {
			this.alignDirection = 'start'
			await this.setPosition(0)
			if (!this.connected) {
				return
			}
		}

		// Consume requests before awaiting layout so newer requests survive this update.
		let request = this.pendingRequest
		let render = this.needsRender || !this.needToCheckCoverage
		this.pendingRequest = null
		this.needsRender = false
		this.needToCheckCoverage = false

		if (!this.measurement.hasMeasured() && this.dataCount > 0) {
			await this.doInitialUpdateForMeasurement()
			if (!this.connected) {
				return
			}
		}

		if (request || render) {
			if (request && this.dataCount > 0) {
				await this.updateByApplying(request)
			}
			else {
				await this.updateWithStartIndexPersist()
			}

			await this.measureRenderedRange()
		}

		if (this.connected && this.dataCount > 0) {
			await this.doCoverageUpdate()
		}
	}

	/** Render few items for measurement when not measured yet. */
	protected async doInitialUpdateForMeasurement() {
		this.alignDirection = 'start'
		this.startIndex = 0
		this.endIndex = Math.min(this.dataCount, this.reservedCount)

		await this.updateRendering(true)

		if (!this.connected) {
			return
		}

		await this.measurement.measureAfterRendered(this.startIndex, this.endIndex)
	}

	/** Reserves space before layout and corrects the estimate once the rows are measured. */
	protected async measureRenderedRange(reserveSpace = true) {
		if (reserveSpace && this.connected) {
			await this.updateRestSize()
		}

		if (!this.connected) {
			return
		}

		await this.measurement.measureAfterRendered(this.startIndex, this.endIndex)
		if (this.connected) {
			await this.afterMeasured()
		}
	}

	/** Update size of spacer after dynamic content progressively. */
	protected async updateRestSize() {
		if (!this.spacer) {
			return
		}

		let size = this.measurement.getSpacerSize(this.endIndex, this.dataCount)

		// A reused spacer can retain a nonzero size from a previous renderer.
		if (size > 0 && size === this.measurement.spacerSize) {
			return
		}

		await barrierDOMWriting()
		if (this.connected) {
			this.doa.setSize(this.spacer, size)
			this.measurement.spacerSize = size
		}
	}

	/** After update complete, and after `measureAfterRendered`, do more check or do element alignment. */
	protected async afterMeasured() {
		await this.alignAfterMeasured()

		if (this.connected) {
			await this.updateRestSize()
		}

		if (this.connected) {
			this.onAfterMeasured()
		}
	}

	/** Preserves the anchored row using the positioning rules of the layout. */
	protected abstract alignAfterMeasured(): Promise<void>

	/** Update when an item index is specified and needs to be applied. */
	protected async updateByApplying(request: RenderRequest) {
		let renderCount = this.endIndex - this.startIndex
		if (request.tryPersistContinuous && renderCount > 0) {
			await barrierDOMReading()

			if (!this.connected) {
				return
			}

			let target = request.index
			let first = Math.min(target, this.locateVisibleIndex('start'))
			let end = Math.max(target + 1, this.locateVisibleIndex('end'))

			// Keep the mounted edge opposite the new rows, regardless of the requested alignment.
			if (end - first <= renderCount) {
				if (target < this.startIndex) {
					await this.updateContinuously('end', end - renderCount, end)
				}
				else {
					await this.updateContinuously('start', first, first + renderCount)
				}

				return
			}
		}

		this.alignDirection = request.alignDirection
		if (request.alignDirection === 'start') {
			this.setIndices(request.index)
		}
		else {
			this.setIndices(undefined, request.index + 1)
		}

		await this.updateRendering(true)
		await this.resetPositions(request)
	}

	/** Update data normally, and try to keep indices and scroll position. */
	protected async updateWithStartIndexPersist() {
		let oldStartIndex = this.startIndex
		let wasEndAligned = this.alignDirection === 'end'
		this.alignDirection = 'start'
		this.setIndices(oldStartIndex)
		await this.updateRendering(true)

		if (this.connected && this.startIndex !== oldStartIndex) {
			await this.resetPositions()
		}
		else if (this.connected && wasEndAligned) {
			await this.setPosition(this.measurement.range.startPosition)
		}
	}

	/** Returns the number of rows needed for the viewport and its buffer. */
	private getRenderCount(): number {
		let currentCount = this.endIndex - this.startIndex
		return this.measurement.getSafeRenderCount(this.reservedPixels, this.reservedCount, currentCount)
	}

	/** Update start and end indices before rendering. */
	protected setIndices(newStartIndex: number | undefined, newEndIndex?: number, renderCount = this.getRenderCount()) {
		if (newStartIndex === undefined) {
			newStartIndex = newEndIndex! - renderCount
		}

		newStartIndex = Math.min(newStartIndex, this.dataCount - renderCount)
		newStartIndex = Math.max(0, newStartIndex)

		newEndIndex = newEndIndex ?? newStartIndex + renderCount
		newEndIndex = Math.max(newEndIndex, newStartIndex + renderCount)
		newEndIndex = Math.min(newEndIndex, this.dataCount)

		this.startIndex = newStartIndex
		this.endIndex = newEndIndex
	}

	/** Resets the slider and optionally aligns a row with the requested viewport edge. */
	protected async resetPositions(request?: RenderRequest) {
		await this.setPosition(this.getResetPosition())
		this.measurement.breakContinuousRenderRange()

		if (!request || this.asFollower || !this.connected) {
			return
		}

		let index = Math.min(Math.max(request.index, this.startIndex), this.endIndex - 1)
		if (request.alignDirection === 'end') {
			index++
		}

		await barrierDOMReading()
		let offset = this.measurement.calcScrollPosition(index, request.alignDirection)
		
		await barrierDOMWriting()
		if (this.connected) {
			this.doa.setScrolled(this.scroller, offset)
			this.justSetScrolled()
		}
	}

	/** Returns the position of the slider's anchored edge. */
	protected abstract getResetPosition(): number

	/** Update start position of rendered result after setting new indices. */
	protected abstract setPosition(position: number): Promise<void>

	/**
	 * Check whether rendered result can cover scroll viewport,
	 * and update if can't, and will also persist content continuous if possible.
	 */
	protected willCheckCoverage() {

		// Reach both start and end edge.
		if (this.startIndex === 0 && this.endIndex === this.dataCount) {
			return
		}

		// Must update according to component, or `untilChildUpdateComplete` will not work.
		this.needToCheckCoverage = true
		this.context.willUpdate()
	}

	/** Extends or replaces the range only when the viewport needs more rows. */
	protected async doCoverageUpdate() {

		// Which direction is un-covered.
		// Only reserve pixels if come from scrolling.
		let reserve = this.scrollState === ScrollState.FromInteraction
			? Math.min(this.reservedPixels / 4, 100)
			: 0
		this.scrollState = ScrollState.None

		let uncovered = await this.measurement.checkCoverage(reserve, this.alignDirection)
		if (!this.connected || !uncovered
			|| uncovered === 'partial-start' && this.startIndex === 0
			|| uncovered === 'partial-end' && this.endIndex === this.dataCount
		) {
			return
		}

		// No intersection, reset indices by current scroll position.
		if (uncovered === 'no-intersection') {
			await this.updatePersistScrollPosition()
		}
		else {
			await this.extendRange(uncovered === 'partial-end' ? 'start' : 'end')
		}

		await this.measureRenderedRange()
	}

	/** Keeps the visible edge and adds at least one row, even if a single row fills the viewport. */
	private async extendRange(direction: 'start' | 'end') {
		await barrierDOMReading()
		if (!this.connected) {
			return
		}

		let visible = this.locateVisibleIndex(direction)
		let count = this.getRenderCount()

		if (direction === 'start') {

			// First item may be very large and can't skip it, but we must render more at end.
			let end = Math.max(visible + count, this.endIndex + 1)
			await this.updateContinuously(direction, visible, end, count)
		}
		else {

			// Last item may be very large and can't skip it, but we must render more at start.
			let start = Math.min(visible - count, this.startIndex - 1)
			await this.updateContinuously(direction, start, visible, count)
		}
	}

	/** Update and make render content continuous. */
	protected async updateContinuously(
		direction: 'start' | 'end',
		start: number,
		end: number,
		count = this.getRenderCount()
	) {
		let oldStart = this.startIndex
		let oldEnd = this.endIndex
		this.setIndices(start, end, count)

		let anchor = direction === 'start' ? this.startIndex : this.endIndex - 1
		if (anchor < oldStart || anchor >= oldEnd) {
			await this.updatePersistScrollPosition()
			return
		}

		// Prepending rows can move the leading spacer even when the last row stays mounted.
		let moved = direction !== this.alignDirection
			|| this.startIndex !== oldStart
			|| direction === 'end' && this.endIndex !== oldEnd

		let position = moved ? await this.getContinuousPosition(oldStart, direction) : null
		this.alignDirection = direction

		await this.updateRendering(false)

		if (this.connected && position !== null) {
			await this.setPosition(position)
		}
	}

	/** Get new position for continuously update. */
	protected async getContinuousPosition(oldStart: number, direction: 'start' | 'end'): Promise<number> {
		await barrierDOMReading()
		let index = direction === 'start' ? this.startIndex : this.endIndex - 1
		let row = getRowElement(this.repeat.children[index - oldStart])
		let start = this.measurement.getSliderStart()

		if (direction === 'start') {

			// If el located at start, it will move by slider padding top,
			// to keep it's position, should remove slider padding.
			return start + this.doa.getOuterOffset(row, this.slider) - this.doa.getStartPadding(this.slider)
		}
		else {

			// If el located at end, it will move up by slider padding bottom,
			// to keep it's position, should add slider bottom padding.
			return start + this.doa.getEndOuterOffset(row, this.slider) + this.doa.getEndPadding(this.slider)
		}
	}

	/** Captures the first mounted row before the DOM switches to a new range. */
	protected async captureAnchor(renderedStart = this.startIndex) {
		await barrierDOMReading()
		if (!this.connected || this.asFollower) {
			return
		}

		let row = getRowElement(this.repeat.children[0])
		
		this.anchor = {
			index: renderedStart,
			offset: this.doa.getOffset(row, this.scroller),
		}
	}

	/** Consumes the anchor and returns its displacement after layout. */
	protected async getAlignmentOffset(): Promise<number> {
		let anchor = this.anchor
		this.anchor = null
		
		if (!anchor) {
			return 0
		}

		await barrierDOMReading()
		if (!this.connected) {
			return 0
		}

		let row = getRowElement(this.repeat.children[anchor.index - this.startIndex])
		return this.doa.getOffset(row, this.scroller) - anchor.offset
	}

	/** Reset indices by current scroll position. */
	protected async updatePersistScrollPosition() {
		let start = await this.measurement.calcStartIndexByScrolled()
		this.alignDirection = 'start'
		this.setIndices(start)
		await this.updateRendering(false)

		if (this.connected) {
			await this.resetPositions()
		}
	}
}
