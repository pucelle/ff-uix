import {barrierDOMReading, effect, trackGet, UnObserved, untilBarriersComplete, UpdateQueue, PartCallbackParameterMask, PerFrameTransitionEasingName} from 'lupos'
import {Repeat, RepeatRenderFn} from './repeat'
import {html, IN_SSR} from 'lupos.html'
import {PartialRenderer} from './repeat-helpers/partial-renderer'
import {LowerIndexWithin} from '../tools'
import {locateVisibleIndexAtOffset} from './repeat-helpers/index-locator'
import {RendererBase} from './repeat-helpers/base-renderer'
import {sleep} from 'ff-kit'


export interface PartialRepeatEvents {

	/** 
	 * 'updated' event only ensure dom tree update,
	 * either scroll position or further adjustment still in progress.
	 * `after-measured` to be fired after partial or live rendering complete and measured.
	 * Can safely read it's properties, like scroll positions and live indices right now.
	 */
	'measured': () => void
}


/** 
 * This component will render partial repeat contents only within viewport.
 * But not like `<LiveRepeat>`, it doesn't manage the whole content of scroller,
 * and can be used to render part of the scrolling contents.
 * 
 * This makes it more flexible, but it's not as efficient as `<LiveRepeat>`,
 * and may cause additional re-layout to adjust scroll position when scrolling up,
 * especially when item sizes are different from each other.
 */
export class PartialRepeat<T = any, E = {}> extends Repeat<T, E & PartialRepeatEvents> {

	/** 
	 * Render function to generate render result by each item.
	 * The second `index` will accept live index.
	 */
	declare renderFn: RepeatRenderFn<T>

	/**
	* How many pixels to reserve to reduce update frequency when scrolling.
	* On Windows, scroll for 100px each time.
	* So `200px` is a reasonable value.
	* For larger area of contents, you may reset this value to `400~500`.
	*/
	reservedPixels: number = 200

	/** 
	 * How many items to reserve to render each time.
	 * Setting it can avoid rendering one for measurement at start,
	 * and can render enough items when doing SSR.
	 * It must be at least `1`.
	 */
	reservedCount: number = 1

	/** 
	 * Guess an item size for first-time paint,
	 * and avoid it checking for item-size and render twice.
	 * If `guessedItemSize` changed more than 33%, will cause restart item size stat.
	 */
	guessedItemSize: number = 0

	/** 
	 * When `true`, will measure every individual item size.
	 * Normally set it to `true` only when item size changes much,
	 * like having expanded sub list.
	 */
	measureItemSizes: boolean = false

	/** Spacers at front or end. */
	protected spacers: HTMLElement[] | null = null

	/** Partial content renderer. */
	protected renderer!: UnObserved<RendererBase>

	/** 
	 * The start index of the first item.
	 * Get sync with renderer before updating.
	 */
	startIndex: number = 0

	/** 
	 * The end slicing index of the live data.
	 * Get sync with renderer before updating.
	 */
	endIndex: number = 0

	/** Latest align direction. */
	alignDirection: 'start' | 'end' = 'start'

	/** Live data, rendering part of all the data. */
	get liveData(): T[] | null {

		// Here we need to ignore tracking indices, or it will cause additional
		// enqueuing when doing custom `updateLiveData`.
		trackGet(this, 'data')

		if (!this.data) {
			return null
		}

		return this.data.slice(this.startIndex, this.endIndex)
	}

	/** Apply `guessedItemSize` property to renderer. */
	@effect
	protected applyGuessedItemSize() {
		this.renderer.setGuessedItemSize(this.guessedItemSize)
	}

	/** Apply `reservedPixels` property to renderer. */
	@effect
	protected applyReservedPixels() {
		if (this.renderer) {
			this.renderer.reservedPixels = this.reservedPixels
		}
	}

	/** Apply `reservedCount` property to renderer. */
	@effect
	protected applyReservedCount() {
		if (this.renderer) {
			this.renderer.reservedCount = this.reservedCount
		}
	}

	/** Apply `data` count to renderer. */
	@effect
	protected applyDataCount() {
		if (this.renderer) {
			if (this.renderer instanceof PartialRenderer) {
				this.renderer.measurement.setMeasuredData(this.measureItemSizes ? this.data : null)
			}

			this.renderer.dataCount = this.data?.length ?? 0
			this.willUpdate()
		}
	}

	/** Update after data change, and also wait for renderer render complete. */
	override async update(this: PartialRepeat<{}>) {

		// `this.$needsUpdate` here is required.
		// component map disconnect and connect soon, so will be enqueued for multiple times.
		if (!this.connected) {
			return
		}

		// Not update before data loaded.
		if (!this.data) {
			return
		}

		let renderer = this.renderer
		if (!IN_SSR && this.measureItemSizes && this.needsHydrate && renderer instanceof PartialRenderer) {
			await barrierDOMReading()
			if (!this.connected || !this.data) {
				return
			}

			if (this.needsHydrate) {
				// Server markup may include more rows than the initial client window.
				let count = Math.min(this.data.length, this.el.children.length)
				renderer.measurement.measureRenderedItemSizes(0, count)
			}
		}

		await renderer.update()
	}

	/** 
	 * Update live data by new indices.
	 * May be called for several times for each time updating.
	 */
	protected updateLiveData(this: PartialRepeat) {
				
		// Do custom tracking, we ignored the tracking of renderer,
		// but still want these getters to be tracked.
		if (this.renderer) {
			this.startIndex = this.renderer.startIndex
			this.endIndex = this.renderer.endIndex
			this.alignDirection = this.renderer.alignDirection
			trackGet(this, 'startIndex', 'endIndex', 'alignDirection')
		}
		else {
			this.endIndex = this.data!.length
			trackGet(this, 'endIndex')
		}

		this.updateRendering()
		this.handleUpdated()
		this.attachSpacers()
	}

	protected override render() {
		let liveData = this.liveData
		if (!liveData) {
			return null
		}

		return html`
			<lu:for ${liveData}>
				${this.renderLiveFn.bind(this)}
			</lu:for>
		`
	}

	/** Replace local index to live index. */
	protected renderLiveFn(item: T, index: number) {
		trackGet(this, 'renderFn')
		return this.renderFn(item, this.startIndex + index)
	}

	protected onAfterMeasured(this: PartialRepeat) {
		this.fire('measured')
	}

	/** Initialize the renderer before the repeat's effects apply data and sizes. */
	protected override onConnected(this: PartialRepeat<any, {}>) {
		super.onConnected()
		this.initSpacers()
		this.initRenderer()
		this.renderer.connect()
	}

	override beforeDisconnectCallback(param: PartCallbackParameterMask) {
		if (!this.connected) {
			return
		}

		super.beforeDisconnectCallback(param)
		
		this.renderer.disconnect()

		// If remove current component from parent, remove spacer also.
		if ((param & PartCallbackParameterMask.AsDirectNode) > 0) {
			if (this.spacers) {
				for (let spacer of this.spacers) {
					spacer.remove()
				}
			}
		}
	}

	/** Prepare spacers without inserting nodes into markup awaiting hydration. */
	protected initSpacers() {
		if (IN_SSR || this.spacers) {
			return
		}

		let tagName = this.el.localName === 'tbody' ? 'tbody' : 'div'
		this.spacers = [document.createElement(tagName), document.createElement(tagName)]
		
		for (let spacer of this.spacers) {
			spacer.style.cssText = 'width: 100%; visibility: hidden;'
			spacer.setAttribute('aria-hidden', 'true')
		}
	}

	/** Insert spacers after the rows hydrate and before measuring them. */
	protected attachSpacers() {
		if (this.spacers && this.connected && !this.spacers[0].parentNode) {
			this.el.before(this.spacers[0])
			this.el.after(this.spacers[1])
		}
	}

	/** Init renderer when connected. */
	protected initRenderer() {
		if (this.renderer) {
			return
		}

		this.renderer = new PartialRenderer(
			this.scroller!,
			this.el,
			this.el,
			this,
			this.doa,
			this.updateLiveData.bind(this),
			this.onAfterMeasured.bind(this),
			this.spacers?.[0] ?? null,
			this.spacers?.[1] ?? null
		)
	}

	/** Check whether item at specified index is rendered. */
	isIndexRendered(index: number): boolean {
		return index >= this.startIndex && index < this.endIndex
	}

	/** Get element at specified index. */
	override getElementAtIndex(index: number): HTMLElement | undefined {
		return this.el.children[index - this.startIndex] as HTMLElement | undefined
	}

	/** 
	 * Get the element index at specified offset.
	 * The offset value is the offset position relative to scroller.
	 * it's not affected by scroll position.
	 * 
	 * Returned index in range `0~data.length`.
	 * 
	 * Note if content in target offset has not been rendered,
	 * e.g. it out of partial rendering range because of away from viewport much.
	 * Would can't get right index result.
	 */
	override getIndexAtOffset(offset: number): LowerIndexWithin {
		let indexAndWithin = locateVisibleIndexAtOffset(
			this.el.children as ArrayLike<Element> as ArrayLike<HTMLElement>,
			this.scroller,
			this.doa,
			offset
		)

		indexAndWithin.index += this.startIndex
		
		return indexAndWithin
	}

	override getStartVisibleIndex(minimumRatio: number = 0): number {
		return this.renderer.locateVisibleIndex('start', minimumRatio) ?? super.getStartVisibleIndex(minimumRatio)
	}

	override getEndVisibleIndex(minimumRatio: number = 0): number {
		return this.renderer.locateVisibleIndex('end', minimumRatio) ?? super.getEndVisibleIndex(minimumRatio)
	}

	/** 
	 * Set start visible index of rendered items.
	 * The data item of this index will be renderer at the topmost or leftmost of the viewport.
	 * You can safely call this before update complete, no additional rendering will cost.
	 */
	setStartVisibleIndex(startIndex: number) {
		this.renderer.setRenderIndices('start', startIndex)
		this.willUpdate()
	}

	override async scrollIndexToStart(index: number, gap?: number, duration?: number, easing?: PerFrameTransitionEasingName): Promise<boolean> {
		await this.toRenderItemAtIndex(index, 'start')

		// Ensure nothing will update any more.
		await sleep(0)

		return super.scrollIndexToStart(index - this.startIndex, gap, duration, easing)
	}

	/** Render the requested index, optionally keeping the current visible range. */
	async toRenderItemAtIndex(
		this: PartialRepeat,
		index: number,
		alignDirection: 'start' | 'end',
		tryPersistContinuous = true
	) {
		if (this.isIndexRendered(index)) {
			return
		}

		let startIndex: number | undefined
		let endIndex: number | undefined

		if (alignDirection === 'start') {
			startIndex = index
		}
		else {
			endIndex = index + 1
		}

		this.renderer.setRenderIndices(alignDirection, startIndex, endIndex, tryPersistContinuous)
		this.willUpdate()

		// Wait update complete.
		await UpdateQueue.untilComplete()

		// Must also wait for barrier complete, then the partial rendering process is complete.
		await untilBarriersComplete()
	}

	override async scrollIndexToView(index: number, gap?: number, duration?: number, easing?: PerFrameTransitionEasingName): Promise<boolean> {
		let alignDirection: 'start' | 'end' = index >= this.startIndex ? 'start' : 'end'
		await this.toRenderItemAtIndex(index, alignDirection)

		// Ensure nothing will update any more.
		await sleep(0)

		return super.scrollIndexToView(index - this.startIndex, gap, duration, easing)
	}
}
