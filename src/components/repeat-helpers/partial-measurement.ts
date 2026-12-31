import {MeasurementBase} from './base-measurement'
import {getRowElement} from './index-locator'


/**
 * It help to do measurement for PartialRenderer,
 * and cache latest render result for it.
 * And help to assist next time rendering.
 */
export class PartialMeasurement extends MeasurementBase {

	/** Data in the order associated with the cached row sizes, when enabled. */
	private measuredData: readonly unknown[] | null = null

	/** Individual row extents, including the space before the following row. */
	private readonly measuredSizes = new Map<number, number>()

	/** A sparse Fenwick tree of measured sizes and counts, indexed from `1`. */
	private readonly totals = new Map<number, {size: number, count: number}>()

	/** Cross-axis size at which the current measurements were taken. */
	private measuredCrossSize: number = 0

	/** Smallest observed row, used as the estimate for rows not yet measured. */
	private estimatedRowSize: number = 0

	/** Get size of latest front spacer that before slider. */
	override getSliderStart(): number {
		return this.range.startPosition
	}

	/** Reads the leading spacer's offset after placement, including on the first jump. */
	protected override getInitialOffset(): number {
		let spacer = this.slider.previousElementSibling as HTMLElement | null
		return spacer ? this.doa.getOffset(spacer, this.scroller) : 0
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
		this.totals.clear()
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

		let children = Array.from(this.repeat.children).slice(0, count).map(getRowElement)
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
				this.setMeasuredSize(startIndex + index, size)
			}
		}
	}

	/** Updates only the sums that contain the changed row. */
	private setMeasuredSize(index: number, size: number) {
		let previous = this.measuredSizes.get(index)
		if (previous === size) {
			return
		}

		this.measuredSizes.set(index, size)
		this.estimatedRowSize = Math.min(this.estimatedRowSize || size, size)

		// Keep counts separate so the estimate for unseen rows can change independently.
		let length = this.measuredData!.length
		
		for (let i = Math.trunc(index) + 1; i <= length; i += (i & -i) >>> 0) {
			let total = this.totals.get(i)
			if (!total) {
				total = {size: 0, count: 0}
				this.totals.set(i, total)
			}

			total.size += size - (previous ?? 0)
			if (previous === undefined) {
				total.count++
			}
		}
	}

	/** Use the collapsed row size for unknown rows even when some measured rows are expanded. */
	override getAverageItemSize(): number {
		return this.estimatedRowSize || super.getAverageItemSize()
	}

	/** Returns the estimated extent before a row, corrected by cached measurements. */
	override getItemPosition(index: number): number {
		let estimate = this.getAverageItemSize()
		if (!this.totals.size) {
			return index * estimate
		}

		let size = index * estimate
		for (let i = Math.trunc(index); i > 0; i = (i & (i - 1)) >>> 0) {
			let total = this.totals.get(i)
			if (total) {
				size += total.size - total.count * estimate
			}
		}

		return size
	}

	/** Include measured rows in the trailing spacer. */
	override getSpacerSize(endIndex: number, dataCount: number): number {
		return this.getRangeSize(endIndex, dataCount)
	}

	/** Locate a scroll jump using the same estimated positions as the spacers. */
	protected override findStartIndex(position: number): number {
		if (!this.measuredData || this.measuredSizes.size === 0) {
			return super.findStartIndex(position)
		}

		let low = 0
		let high = this.measuredData.length

		while (low < high) {
			let middle = Math.ceil((low + high) / 2)
			if (this.getItemPosition(middle) <= position) {
				low = middle
			}
			else {
				high = middle - 1
			}
		}

		return low
	}

	/** Skips updates when the viewport only shows content before or after the list. */
	protected override isOutsideViewport(listStart: number, sliderEnd: number, viewportSize: number): boolean {
		return sliderEnd + this.spacerSize < 0 || listStart > viewportSize
	}
}
