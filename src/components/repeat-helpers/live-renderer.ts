import {barrierDOMWriting} from 'lupos'
import {RendererBase} from './base-renderer'
import {LiveMeasurement} from './live-measurement'


/**
 * What a live renderer do:
 *
 * When initialize or update from applying start index:
 * - Update indices.
 * - Update spacer height and scroll position.
 * - Cause scroll event dispatched
 * - Validate scroll viewport coverage and re-render if required.
 *
 * When scrolling up or down / left or right:
 * - Validate scroll viewport coverage and adjust `startIndex`
 *   or `endIndex` a little if not fully covered.
 */
export class LiveRenderer extends RendererBase {

	/** The measurements relative to the scroll container. */
	override readonly measurement = new LiveMeasurement(this)

	/** Saves the first visible row before the slider leaves its container. */
	protected override disposeScrollerSize() {
		super.disposeScrollerSize()

		// For restoring scroll position later.
		// Here can't `barrierDOMReading`, or it delays node removing,
		// can cause element existing with it's toggling content at same time.
		if (!this.asFollower && this.endIndex > this.startIndex) {
			this.setRenderIndex(this.locateVisibleIndex('start'))
		}
	}

	/** Returns the estimated position of the slider's anchored edge. */
	protected override getResetPosition(): number {
		let index = this.alignDirection === 'start' ? this.startIndex : this.endIndex
		return this.measurement.getItemPosition(index)
	}

	/** Positions one edge and releases the opposite edge so the slider can resize. */
	protected override async setPosition(position: number) {
		await barrierDOMWriting()
		if (!this.connected) {
			return
		}

		if (this.alignDirection === 'start') {
			this.doa.setStartPosition(this.slider, position + 'px')
			this.doa.setEndPosition(this.slider, 'auto')
		}
		else {
			this.doa.setStartPosition(this.slider, 'auto')
			this.doa.setEndPosition(this.slider, this.measurement.scrollerSize - position + 'px')
		}
	}

	/** Keeps the anchored row visible when an end-aligned slider reaches the list start. */
	protected override async alignAfterMeasured() {
		let range = this.measurement.range
		if (this.alignDirection !== 'end' || this.endIndex === 0) {
			return
		}

		if (this.startIndex > 0 && range.startPosition > 0) {
			return
		}

		await this.captureAnchor()
		if (this.startIndex === 0) {
			this.alignDirection = 'start'
		}

		// Front spacer have too much difference when scrolling up.
		// Assume we have a title at index `0` have 50px, and other contents are all 200px.
		// And right now the `startIndex` is `1`. So we can't simply fix front size.
		let start = this.measurement.fixFrontSpacerSize(range.startPosition, this.startIndex)

		// Will not measure again, so need to reset positions.
		this.measurement.resetPositions(start)
		await this.setPosition(this.alignDirection === 'start' ? start : range.endPosition)

		let offset = await this.getAlignmentOffset()
		if (Math.abs(offset) > 5) {
			await barrierDOMWriting()
			
			if (this.connected) {
				this.doa.setScrolled(this.scroller, this.doa.getScrolled(this.scroller) + offset)
				this.justSetScrolled()
			}
		}
	}
}
