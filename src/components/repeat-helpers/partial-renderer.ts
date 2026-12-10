import {DirectionalOverflowAccessor} from './directional-overflow-accessor'
import {PartialMeasurement} from './partial-measurement'
import {barrierDOMReading, barrierDOMWriting} from 'lupos'
import {Component} from 'lupos.html'
import {RendererBase} from './base-renderer'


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

	declare measurement: PartialMeasurement

	readonly frontSpacer: HTMLElement | null
	readonly backSpacer: HTMLElement | null
	
	constructor(
		scroller: HTMLElement,
		slider: HTMLElement,
		repeat: HTMLElement,
		context: Component,
		doa: DirectionalOverflowAccessor,
		updateCallback: () => void,
		onAfterMeasured: () => void,
		frontSpacer: HTMLElement | null = null,
		backSpacer: HTMLElement | null = null
	) {
		super(scroller, slider, repeat, context, doa, updateCallback, onAfterMeasured)
		this.frontSpacer = frontSpacer
		this.backSpacer = backSpacer
	}

	protected initMeasurement() {
		return new PartialMeasurement(this.scroller, this.slider, this.repeat, this.context, this.doa)
	}

	protected async resetPositions(
		resetScroll: boolean,
		alignToStartIndex: number = this.startIndex,
		alignToEndIndex: number = this.endIndex
	) {
		let frontSize = this.measurement.getNormalFrontSpacerSize(this.startIndex)
		await this.setPosition(frontSize)

		// Break continuous render range.
		this.measurement.breakContinuousRenderRange()

		// Scroll to align to specified index.
		if (resetScroll) {
			alignToStartIndex = Math.min(Math.max(alignToStartIndex, this.startIndex), this.endIndex - 1)
			alignToEndIndex = Math.max(Math.min(alignToEndIndex, this.endIndex), this.startIndex)

			let scrollPosition = this.measurement.calcScrollPosition(alignToStartIndex, this.alignDirection)
			await barrierDOMWriting()

			if (!this.connected) {
				return
			}

			this.doa.setScrolled(this.scroller, scrollPosition)
		}
	}

	protected async setPosition(position: number) {
		this.measurement.setFrontSpacerSize(position)

		if (this.frontSpacer) {
			await barrierDOMWriting()

			if (!this.connected) {
				return
			}

			this.doa.setSize(this.frontSpacer, position)
		}
	}

	protected async updateRestSize() {
		if (!this.backSpacer) {
			return
		}

		let backSize = this.measurement.getNormalBackSpacerSize(this.endIndex, this.dataCount)
		let fixedBackSize = this.measurement.fixBackSpacerSize(backSize, this.endIndex, this.dataCount)

		await barrierDOMWriting()

		if (!this.connected) {
			return
		}

		this.doa.setSize(this.backSpacer, fixedBackSize)
		this.measurement.setBackSpacerSize(fixedBackSize)
	}

	protected override async afterMeasured() {
		await this.alignByResettingFrontSize()
		super.afterMeasured()
	}

	/** Do element alignment by adjusting scroll offset. */
	protected async alignByResettingFrontSize() {
		if (this.startIndex === 0) {
			
			// A list replacement can keep the previous spacer without scheduling an anchor adjustment.
			this.needToAlign = null

			if (this.measurement.frontSpacerSize !== 0) {
				await this.setPosition(0)
			}

			return
		}

		if (!this.needToAlign) {
			return
		}

		// Why we can't adjust scroll position to align?
		// When mouse are dragging scrollbar thumb, if adjust scroll position,
		// the adjusted difference will soon apply again to the scroll position
		// when next time triggers scroll events.
		// E.g.,
		// Normally 100px per item, and one 1000px item existing at index 1.
		// When new startIndex becomes 0, will firstly render 100px of each item,
		// and cause -900px collapse, to restore it, you need to move scroll position
		// by +900px, but when next time scroll, will add another +900px scroll.

		await barrierDOMReading()
		let child = this.getRepeatChild(this.needToAlign.index - this.startIndex)
		let newOffset = this.doa.getOffset(child, this.scroller)
		let offsetDiff = newOffset - this.needToAlign.offset

		await barrierDOMWriting()
		let frontSize = this.measurement.frontSpacerSize
		let newFrontSize = frontSize - offsetDiff

		let fixedFrontSize = this.measurement.fixFrontSpacerSize(newFrontSize, this.startIndex)
		if (fixedFrontSize !== frontSize) {
			await this.setPosition(fixedFrontSize)
		}

		this.needToAlign = null
	}

	protected async getContinuousPosition(oldStartIndex: number, _alignDirection: 'start' | 'end') {
		let position: number

		// Render more at end, can directly know the new position.
		if (this.startIndex >= oldStartIndex) {
			let elIndex = this.startIndex - oldStartIndex
			let el = this.getRepeatChild(elIndex)

			if (el.localName === 'slot') {
				el = el.firstElementChild as HTMLElement
			}

			await barrierDOMReading()

			// If el located at start, it will move by slider padding top,
			// to keep it's position, should remove slider padding.
			position = this.measurement.frontSpacerSize
				+ this.doa.getOuterOffset(el, this.slider)
				- this.doa.getStartPadding(this.slider)
		}

		// Prepend using measured sizes where possible, then align the same existing row.
		else {
			position = this.measurement.frontSpacerSize
				- this.measurement.getEstimatedRangeSize(this.startIndex, oldStartIndex)

			await this.setNeedToAlign(0, oldStartIndex)
		}
	
		return position
	}
}
