import {getChangeRate, PartialSizeStat} from './partial-size-stat'
import {DirectionalOverflowAccessor} from './directional-overflow-accessor'
import {barrierDOMReading} from 'lupos'


/** Represents the part of the viewport that needs more rows. */
type UncoveredDirection = 'partial-start' | 'partial-end' | 'no-intersection'


/** Represents the elements and axis used to measure a virtual list. */
export interface MeasurementOptions {

	/** The scroll container. */
	scroller: HTMLElement

	/** The element that moves as the rendered range changes. */
	slider: HTMLElement

	/** The parent of the rendered rows. */
	repeat: HTMLElement

	/** The axis used for sizes and offsets. */
	doa: DirectionalOverflowAccessor
}


/** Represents a half-open row range and its pixel boundaries relative to the list. */
interface MeasuredRange {

	/** Latest start index when last time measuring. */
	startIndex: number

	/** Latest end index when last time measuring. */
	endIndex: number

	/** The leading edge of the first row. */
	startPosition: number

	/** The trailing edge of the last row. */
	endPosition: number
}


/**
 * It help to do measurement for PartialRenderer and LiveRenderer,
 * and cache latest render result for it.
 * And help to assist next time rendering.
 */
export abstract class MeasurementBase {

	/** The scroll container. */
	protected readonly scroller: HTMLElement

	/** The positioned content, which may wrap the repeat. */
	protected readonly slider: HTMLElement

	/** The parent of the rendered rows. */
	protected readonly repeat: HTMLElement

	/** Help to get and set based on overflow direction. */
	protected readonly doa: DirectionalOverflowAccessor

	/** Do rendered item size statistic, guess item size. */
	protected readonly stat = new PartialSizeStat()

	/** Indicates a continuous render range to make it more precisely to compute item size. */
	private continuousRange: MeasuredRange | null = null

	/** Initial item size, now valid after measured. */
	private guessedItemSize = 0

	/**
	 * Latest scroller size.
	 * Readonly outside.
	 */
	scrollerSize = 0

	/** The last size applied to the trailing or full-list spacer. */
	spacerSize = 0

	/** The most recently measured window. */
	readonly range: MeasuredRange = {
		startIndex: 0,
		endIndex: 0,
		startPosition: 0,
		endPosition: 0,
	}

	constructor(options: MeasurementOptions) {
		this.scroller = options.scroller
		this.slider = options.slider
		this.repeat = options.repeat
		this.doa = options.doa
	}

	/** Read new scroller size. */
	async readScrollerSize() {
		await barrierDOMReading()
		this.scrollerSize = this.doa.getClientSize(this.scroller)
	}

	/**
	 * Guess an item size for first-time paint,
	 * and avoid it checking for item-size and render twice when initialization.
	 */
	setGuessedItemSize(size: number) {
		if (getChangeRate(size, this.stat.getAverageSize()) > 0.33) {
			this.stat.reset()
		}

		this.guessedItemSize = size
	}

	/** Whether has measured or specified guessed item size. */
	hasMeasured(): boolean {
		return this.getAverageItemSize() > 0
	}

	/** Get item size. */
	getAverageItemSize(): number {
		return this.stat.getAverageSize() || this.guessedItemSize
	}

	/**
	 * Get safe render count of items to render.
	 * If `proposed` specified, and finally render count close to it, will use it.
	 */
	getSafeRenderCount(reservedPixels: number, reservedCount: number, proposed: number): number {
		let itemSize = this.getAverageItemSize()
		if (this.scrollerSize === 0 || itemSize === 0) {
			return reservedCount
		}

		// Because normally can scroll twice per frame.
		let totalSize = this.scrollerSize + reservedPixels
		let minimumCount = this.scrollerSize / itemSize
		let count = totalSize / itemSize

		if (Math.abs(count - proposed) <= 0.5 && proposed > minimumCount) {
			return Math.max(reservedCount, proposed)
		}

		return Math.max(reservedCount, Math.ceil(count))
	}

	/** If re-render from a new index, call this. */
	breakContinuousRenderRange() {
		this.continuousRange = null
	}

	/** Returns the estimated distance from the list start to a row boundary. */
	getItemPosition(index: number): number {
		return this.getAverageItemSize() * index
	}

	/** Returns the extent of a half-open range of rows. */
	getRangeSize(startIndex: number, endIndex: number): number {
		return this.getItemPosition(endIndex) - this.getItemPosition(startIndex)
	}

	/** Returns the scroll offset that aligns an inclusive start or exclusive end. */
	calcScrollPosition(index: number, alignAt: 'start' | 'end'): number {
		let position = this.getInitialOffset() + this.getItemPosition(index)
		return alignAt === 'start' ? position : position - this.scrollerSize
	}

	/** Returns the offset of the full list within its scroll container. */
	protected getInitialOffset(): number {
		return 0
	}

	/** Calc new start index by current scrolled position. */
	async calcStartIndexByScrolled(): Promise<number> {
		await barrierDOMReading()

		let offset = this.doa.getScrolled(this.scroller) - this.getInitialOffset()
		return this.findStartIndex(offset)
	}

	/** Returns the estimated row at an offset relative to the full list. */
	protected findStartIndex(offset: number): number {
		let itemSize = this.getAverageItemSize()
		return itemSize > 0 ? Math.floor(offset / itemSize) : 0
	}

	/** Every time after update complete, do measurement. */
	async measureAfterRendered(startIndex: number, endIndex: number) {
		await barrierDOMReading()

		// Note here:
		// Normally we should ensure all children have render complete,
		// but later we found it would brings complex logics to `UpdateQueue`,
		// and otherwise, some updates may happen in deeper micro tasks.
		// So here we roughly measure for a base size, and adjust other
		// logics like `updateContinuously` to read precise size dynamically.
		let clientSize = this.doa.getClientSize(this.slider)
		let range = this.range
		range.startIndex = startIndex
		range.endIndex = endIndex
		range.startPosition = this.getSliderStart()
		range.endPosition = range.startPosition + clientSize

		this.updateAverageSize(clientSize - this.doa.getInnerSize(this.slider))
	}

	/** Returns the current slider position relative to the list, before the next measurement. */
	getSliderStart(): number {

		// Note here use `getOffset(...)` but not cached `startPosition`.
		return this.doa.getOffset(this.slider, this.scroller)
	}

	/** Extends the measured span, counting the slider padding only once. */
	private updateAverageSize(paddingSize: number) {
		let current = this.range
		let span = this.continuousRange

		if (!span) {
			span = this.continuousRange = {...current}
		}
		else {
			if (current.startIndex > span.startIndex && current.endIndex < span.endIndex) {
				return
			}

			if (current.startIndex <= span.startIndex) {
				span.startIndex = current.startIndex
				span.startPosition = current.startPosition
			}

			if (current.endIndex >= span.endIndex) {
				span.endIndex = current.endIndex
				span.endPosition = current.endPosition
			}
		}

		let count = span.endIndex - span.startIndex
		let size = span.endPosition - span.startPosition - paddingSize

		// Avoid update when hidden.
		if (count > 0 && size > 0) {
			this.stat.updateRange(count, size)
		}
	}

	/** Moves the measured window without changing its size. */
	resetPositions(startPosition: number) {
		this.range.endPosition += startPosition - this.range.startPosition
		this.range.startPosition = startPosition
	}

	/** Fix front spacer size to limit it in range. */
	fixFrontSpacerSize(frontSize: number, startIndex: number): number {
		let expected = this.getItemPosition(startIndex)
		return startIndex === 0 || getChangeRate(frontSize, expected) > 0.5 ? expected : frontSize
	}

	/** Returns the space needed after rendering the current window. */
	abstract getSpacerSize(endIndex: number, dataCount: number): number

	/** Check cover situation and decide where to render more contents. */
	async checkCoverage(reservedPixels: number, direction: 'start' | 'end'): Promise<UncoveredDirection | null> {
		await barrierDOMReading()

		let viewportSize = this.doa.getClientSize(this.scroller)
		let listStart = this.getInitialOffset() - this.doa.getScrolled(this.scroller)
		let start = listStart + this.getSliderStart()
		let end = start + this.doa.getClientSize(this.slider)

		if (this.isOutsideViewport(listStart, end, viewportSize)) {
			return null
		}

		if (end < 0 || start > viewportSize) {
			return 'no-intersection'
		}

		// The `1px` is because sometimes close to edge but have 0.000px diff.
		if (start > 1) {
			return 'partial-start'
		}

		if (end < viewportSize - 1) {
			return 'partial-end'
		}

		if (direction === 'end' && start + reservedPixels > 0) {
			return 'partial-start'
		}

		if (direction === 'start' && end - reservedPixels < viewportSize) {
			return 'partial-end'
		}

		return null
	}

	/** Whether the entire list is outside a viewport shared with other content. */
	protected isOutsideViewport(_listStart: number, _sliderEnd: number, _viewportSize: number): boolean {
		return false
	}
}
