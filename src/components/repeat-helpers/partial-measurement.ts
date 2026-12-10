import {barrierDOMReading} from 'lupos'
import {MeasurementBase, UnCoveredDirection} from './base-measurement'


/**
 * It help to do measurement for PartialRenderer,
 * and cache latest render result for it.
 * And help to assist next time rendering.
 */
export class PartialMeasurement extends MeasurementBase {

	/** 
	 * The initial slider position relative to whole scroll content,
	 * Only affected by contents before slider.
	 */
	initialPosition: number = 0

	/** Size of latest back spacer that after slider. */
	backSpacerSize: number = 0

	/** Data in the order associated with the cached row sizes, when enabled. */
	private measuredData: readonly unknown[] | null = null

	/** Individual row extents, including the space before the following row. */
	private readonly measuredSizes = new Map<number, number>()

	/** Cross-axis size at which the current measurements were taken. */
	private measuredCrossSize: number = 0

	/** Smallest observed row, used as the estimate for rows not yet measured. */
	private estimatedRowSize: number = 0

	/** Get size of latest front spacer that before slider. */
	get frontSpacerSize() {
		return this.sliderPositions.startPosition
	}

	override calcSliderPosition(index: number, _alignAt: 'start' | 'end'): number {
		return this.getEstimatedRangeSize(0, index) + this.initialPosition
	}

	/** Discard cached extents when data changes order or measurement is disabled. */
	setMeasuredData(data: readonly unknown[] | null) {
		let previous = this.measuredData
		if (previous === data || (
			previous && data && previous.length === data.length && data.every((item, index) => item === previous[index])
		)) {
			return
		}

		this.measuredData = data?.slice() ?? null
		this.measuredCrossSize = 0
		this.clearMeasuredSizes()
	}

	/** Clear estimates measured in a different layout or for a different list. */
	private clearMeasuredSizes() {
		this.measuredSizes.clear()
		this.estimatedRowSize = 0
		this.stat.reset()
		this.breakContinuousRenderRange()
	}

	/** Measure the visible range and retain sizes when its rows leave the DOM. */
	override async measureAfterRendered(startIndex: number, endIndex: number) {
		await super.measureAfterRendered(startIndex, endIndex)
		this.measureRenderedItemSizes(startIndex, endIndex)
	}

	/** Read rendered row extents without requiring the client spacers to be attached. */
	measureRenderedItemSizes(startIndex: number, endIndex: number) {
		if (!this.measuredData) {
			return
		}

		let crossSize = this.doa.getCrossClientSize(this.slider)
		if (crossSize === 0) {
			return
		}

		if (crossSize !== this.measuredCrossSize) {
			this.measuredCrossSize = crossSize
			this.clearMeasuredSizes()
		}

		let count = endIndex - startIndex

		let children = Array.from(this.repeat.children).slice(0, count).map(node => {
			return (node.localName === 'slot' ? node.firstElementChild : node) as HTMLElement | null
		})

		let offsets = children.map(child => child ? this.doa.getOuterOffset(child, this.slider) : undefined)
		let previousGap = 0

		for (let index = 0; index < children.length; index++) {
			let child = children[index]
			let offset = offsets[index]

			if (!child || offset === undefined) {
				continue
			}

			let end = this.doa.getEndOuterOffset(child, this.slider)
			let nextOffset = offsets[index + 1]

			if (nextOffset !== undefined) {
				previousGap = nextOffset - end
			}

			let size = (nextOffset ?? end + previousGap) - offset
			if (size > 0) {
				this.measuredSizes.set(startIndex + index, size)
				this.estimatedRowSize = Math.min(this.estimatedRowSize || size, size)
			}
		}
	}

	/** Use the collapsed row size for unknown rows even when some measured rows are expanded. */
	override getAverageItemSize(): number {
		return this.estimatedRowSize || super.getAverageItemSize()
	}

	/** Estimate a range using each known row's actual contribution. */
	getEstimatedRangeSize(startIndex: number, endIndex: number): number {
		let estimate = this.getAverageItemSize()
		let size = (endIndex - startIndex) * estimate
		
		for (let [index, measuredSize] of this.measuredSizes) {
			if (index >= startIndex && index < endIndex) {
				size += measuredSize - estimate
			}
		}

		return size
	}

	/** Include measured rows in the leading spacer. */
	override getNormalFrontSpacerSize(startIndex: number): number {
		return this.getEstimatedRangeSize(0, startIndex)
	}

	/** Include measured rows in the trailing spacer. */
	override getNormalBackSpacerSize(endIndex: number, dataCount: number): number {
		return this.getEstimatedRangeSize(endIndex, dataCount)
	}

	/** Locate a scroll jump using the same estimated positions as the spacers. */
	override async calcStartIndexByScrolled(): Promise<number> {
		if (!this.measuredData || this.measuredSizes.size === 0) {
			return super.calcStartIndexByScrolled()
		}

		await barrierDOMReading()

		let scrolled = this.doa.getScrolled(this.scroller)
		let initialOffset = this.doa.getOffset(this.slider.previousElementSibling as HTMLElement, this.scroller)
		let position = scrolled - initialOffset
		let low = 0
		let high = this.measuredData.length
		
		while (low < high) {
			let middle = Math.ceil((low + high) / 2)
			if (this.getEstimatedRangeSize(0, middle) <= position) {
				low = middle
			}
			else {
				high = middle - 1
			}
		}

		return low
	}

	protected updateSliderPositions(sliderClientSize: number) {

		// front spacer size will be set by `setFrontSpacerSize`.
		this.initialPosition = this.doa.getOffset(this.slider.previousElementSibling as HTMLElement, this.scroller)
		this.sliderPositions.endPosition = this.sliderPositions.startPosition + sliderClientSize
	}

	/** Move the measured slider without changing its measured size. */
	setFrontSpacerSize(frontSize: number) {
		this.resetPositions(frontSize)
	}

	/** Set back spacer size. */
	setBackSpacerSize(backSize: number) {
		this.backSpacerSize = backSize
	}

	/** Check cover situation and decide where to render more contents. */
	async checkUnCoveredDirection(reservedPixels: number, alignDirection: 'start' | 'end'): Promise<UnCoveredDirection | null> {
		await barrierDOMReading()

		let scrollerSize = this.doa.getClientSize(this.scroller)
		let sliderSize = this.doa.getClientSize(this.slider)
		let scrolled = this.doa.getScrolled(this.scroller)
		let initialPosition = this.doa.getOffset(this.slider.previousElementSibling as HTMLElement, this.scroller)
		let scrollerStart = initialPosition - scrolled
		let sliderStart = this.frontSpacerSize + scrollerStart
		let sliderEnd = sliderStart + sliderSize
		let scrollerEnd = sliderEnd + this.backSpacerSize

		// Out-of-view at start.
		if (scrollerEnd < 0) {
			return 'out-view-start'
		}

		// Out-of-view at end.
		if (scrollerStart > scrollerSize) {
			return 'out-view-end'
		}
	
		// No intersection, reset indices by current scroll position.
		let hasNoIntersection = sliderEnd < 0 || sliderStart > scrollerSize
		if (hasNoIntersection) {
			return 'no-intersection'
		}

		// Can't cover and need to render more items at top/left.
		// The `1px` is because sometimes close to edge but have 0.000px diff.
		if (sliderStart - 1 > 0) {
			return 'partial-start'
		}

		// Can't cover and need to render more items at bottom/right.
		if (sliderEnd + 1 < scrollerSize) {
			return 'partial-end'
		}

		// Can't cover and need to render more items at top/left.
		if (alignDirection === 'end' && sliderStart + reservedPixels > 0) {
			return 'partial-start'
		}

		// Can't cover and need to render more items at bottom/right.
		if (alignDirection === 'start' && sliderEnd - reservedPixels < scrollerSize) {
			return 'partial-end'
		}

		// No need to render more.
		return null
	}
}
