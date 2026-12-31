import {ListUtils} from 'ff-kit'
import {DirectionalOverflowAccessor} from './directional-overflow-accessor'
import {LowerIndexWithin} from '../../tools'


/** Returns the element that provides the layout of a rendered row. */
export function getRowElement(node: Element): HTMLElement {
	return (node.localName === 'slot' ? node.firstElementChild ?? node : node) as HTMLElement
}


/**
 * Locate the first or after the last element in els that is at least partial visible.
 * `minimumRatio` specifies the size of visible part relative to full size,
 * only when intersection rate greater the element get recognized as visible.
 * Returned range is `0 ~ list.length`.
 *
 * It can automatically resolve slot child elements.
 */
export function locateVisibleIndex(
	els: ArrayLike<Element>,
	scroller: HTMLElement,
	doa: DirectionalOverflowAccessor,
	direction: 'start' | 'end',
	minimumRatio: number = 0
): number {
	let scrollerSize = doa.getClientSize(scroller)
	let scrolled = doa.getScrolled(scroller)
	let preferFlag = direction === 'end' ? -1 : 1

	let index = ListUtils.quickBinaryFindInsertIndex(els, function(node) {
		let el = getRowElement(node)
		let start = doa.getOffset(el, scroller) - scrolled
		let size = doa.getOffsetSize(el)
		let end = start + size
		let ratio = (Math.min(end, scrollerSize) - Math.max(start, 0)) / Math.min(size, scrollerSize)

		if (ratio <= minimumRatio) {

			// Above, move right.
			if (start < 0) {
				return -1
			}

			// Below, move left.
			else {
				return 1
			}
		}

		// Move to right if `locateLast` is `1`.
		else {
			return preferFlag
		}
	})

	return index
}


/**
 * Locate the element in els that is in specified offset position.
 * Returned index in range `0~els.length`.
 */
export function locateVisibleIndexAtOffset(
	els: ArrayLike<Element>,
	scroller: HTMLElement,
	doa: DirectionalOverflowAccessor,
	offset: number,
): LowerIndexWithin {
	let scrolled = doa.getScrolled(scroller)

	// In scroller origin.
	let position = offset - scrolled

	let within = false

	function flag(node: Element): number {
		let el = getRowElement(node)
		let start = doa.getOffset(el, scroller) - scrolled
		let size = doa.getOffsetSize(el)
		let end = start + size

		if (position < start) {
			return 1
		}

		else if (position > end) {
			return -1
		}

		else {
			return 0
		}
	}

	let index = ListUtils.quickBinaryFindLowerInsertIndex(els, flag)

	// Move to left when in the space between two.
	if (index >= 0 && index < els.length) {
		let flagValue = flag(els[index])
		within = flagValue === 0
	}

	return {index, within}
}
