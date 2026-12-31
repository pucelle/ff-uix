import {barrierDOMWriting} from 'lupos'
import {RendererBase, RendererOptions} from './base-renderer'
import {PartialMeasurement} from './partial-measurement'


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
export class PartialRenderer extends RendererBase {

	/** The measurements relative to the start of this list. */
	override readonly measurement = new PartialMeasurement(this)

	/** The space reserved for rows before the current window. */
	readonly frontSpacer: HTMLElement | null

	constructor(options: RendererOptions, frontSpacer: HTMLElement | null, backSpacer: HTMLElement | null) {
		super(options, backSpacer)
		this.frontSpacer = frontSpacer
	}

	/** Returns the estimated extent of the rows before the window. */
	protected override getResetPosition(): number {
		return this.measurement.getItemPosition(this.startIndex)
	}

	/** Moves the window by resizing its leading spacer. */
	protected override async setPosition(position: number) {
		this.measurement.resetPositions(position)
		if (this.frontSpacer) {
			await barrierDOMWriting()
			if (this.connected) {
				this.doa.setSize(this.frontSpacer, position)
			}
		}
	}

	/** Corrects the spacer while leaving the scroll offset under the user's control. */
	protected override async alignAfterMeasured() {
		let frontSize = this.measurement.getSliderStart()
		if (this.startIndex === 0) {

			// A list replacement can keep the previous spacer without scheduling an anchor adjustment.
			this.anchor = null
			if (frontSize !== 0) {
				await this.setPosition(0)
			}
		}
		else if (this.anchor) {

			// Why we can't adjust scroll position to align?
			// When mouse are dragging scrollbar thumb, if adjust scroll position,
			// the adjusted difference will soon apply again to the scroll position
			// when next time triggers scroll events.
			// E.g.,
			// Normally 100px per item, and one 1000px item existing at index 1.
			// When new startIndex becomes 0, will firstly render 100px of each item,
			// and cause -900px collapse, to restore it, you need to move scroll position
			// by +900px, but when next time scroll, will add another +900px scroll.
			let offset = await this.getAlignmentOffset()
			let size = this.measurement.fixFrontSpacerSize(frontSize - offset, this.startIndex)
			
			if (size !== frontSize) {
				await this.setPosition(size)
			}
		}
	}

	/** Estimates prepended rows until the original first row can be measured again. */
	protected override async getContinuousPosition(oldStart: number): Promise<number> {
		if (this.startIndex >= oldStart) {
			return super.getContinuousPosition(oldStart, 'start')
		}

		// Prepend using measured sizes where possible, then align the same existing row.
		await this.captureAnchor(oldStart)
		return this.measurement.getSliderStart() - this.measurement.getRangeSize(this.startIndex, oldStart)
	}
}
