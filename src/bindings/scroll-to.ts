import {HVDirection} from 'ff-kit'
import {AnimationFrame, Binding, Part, PerFrameTransitionEasingName} from 'lupos'
import {IN_SSR} from 'lupos.html'
import {DOMScroll} from '../tools'


/** How to reveal an element when it connects. */
export interface ScrollToOptions {
	where: 'start' | 'view'
	direction?: HVDirection
	gap?: number
	duration?: number
	easing?: PerFrameTransitionEasingName

	/** 
	 * Resolve a descendant as scroll to target after layout,
	 * allowing partially rendered content to load fully before resolving.
	 */
	target?: (el: HTMLElement) => HTMLElement | null | Promise<HTMLElement | null>
}


/**
 * `:scrollTo` helps to scroll current element into view
 * or to at the start of scroller after it connected each time.
 */
export class scrollTo implements Binding, Part {

	protected readonly el: HTMLElement
	protected options: ScrollToOptions | null = null

	/** The animation frame id for later resolving the target scroll to element. */
	private frame: number | null = null

	constructor(el: Element) {
		this.el = el as HTMLElement
	}

	update(options: ScrollToOptions | null = null) {
		this.options = options
	}

	/** Wait for popup alignment before resolving a descendant. */
	afterConnectCallback() {
		if (!this.options || IN_SSR) {
			return
		}

		if (this.options.target) {

			// Using UpdateQueue.untilComplete can't ensure the fully updated when in popup.
			let frame = this.frame = AnimationFrame.requestNext(async () => {
				let target = await this.options?.target?.(this.el)

				if (this.frame === frame && target && this.el.contains(target)) {
					this.scroll(target)
				}
			})
		}
		else {
			this.scroll(this.el)
		}
	}

	/** Apply the same scroll options to the bound element or its target. */
	private scroll(el: HTMLElement) {
		if (this.options) {
			let {where, direction, gap, duration, easing} = this.options
			let scroll = where === 'start' ? DOMScroll.scrollToStart : DOMScroll.scrollToView
			
			scroll(el, direction, gap, duration, easing)
		}
		else {
			DOMScroll.scrollToStart(this.el)
		}
	}

	/** Ignore pending work if the element closes or reconnects. */
	beforeDisconnectCallback() {
		if (this.frame !== null) {
			AnimationFrame.cancel(this.frame)
			this.frame = null
		}
	}
}
