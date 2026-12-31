import {ValueListUtils} from 'ff-kit'
import {MeasurementBase} from './base-measurement'


/**
 * It help to do measurement for LiveRenderer,
 * and cache latest render results for them.
 * And help to assist next time rendering.
 */
export class LiveMeasurement extends MeasurementBase {

	/**
	 * If provided, it specifies the suggested end position of each item,
	 * to indicate the base size of each item.
	 * The size has no need to represent real size,
	 * only represents the mutable part would be enough.
	 * Which means: can ignores shared paddings or margins.
	 */
	preEndPositions: number[] | null = null

	/** Uses the supplied cumulative positions when available. */
	override getItemPosition(index: number): number {
		return this.preEndPositions?.[index - 1] ?? super.getItemPosition(index)
	}

	/** Locates the row containing an offset within the list. */
	protected override findStartIndex(offset: number): number {
		return this.preEndPositions
			? ValueListUtils.binaryFindInsertIndex(this.preEndPositions, offset)
			: super.findStartIndex(offset)
	}

	/** Calculate the size of the only spacer. */
	override getSpacerSize(endIndex: number, dataCount: number): number {
		let range = this.range
		if (dataCount === 0) {
			return 0
		}

		if (endIndex === dataCount && range.endIndex === dataCount) {
			return range.endPosition
		}

		if (this.preEndPositions?.length === dataCount) {
			return this.getItemPosition(dataCount)
		}

		// The previous window may extend past the end after a data replacement.
		if (range.endIndex > 0 && range.endIndex <= dataCount && range.endPosition > 0) {
			return range.endPosition + this.getRangeSize(range.endIndex, dataCount)
		}

		if (range.startIndex > 0 && range.startIndex <= dataCount && range.startPosition > 0) {
			return range.startPosition + this.getRangeSize(range.startIndex, dataCount)
		}

		return this.getItemPosition(dataCount)
	}
}
