import {DOMEvents, Observed} from 'lupos'


export class Device implements Observed {

	/** When under pad size. */
	pad = typeof window !== 'undefined' ? window.innerWidth <= 1024 : false

	/** When under phone size. */
	phone = typeof window !== 'undefined' ? window.innerWidth <= 768 : false

	/** Whether the viewport is at least as tall as it is wide. */
	portrait = typeof window !== 'undefined' && window.innerHeight >= window.innerWidth

	/** Whether the viewport is wider than it is tall. */
	get landscape(): boolean {
		return !this.portrait
	}

	/** Current device width. */
	width = typeof window !== 'undefined' ? window.innerWidth : 1920

	/** Whether use finger mainly to touch. */
	readonly touch: boolean

	/** Whether use mouse mainly to operate. */
	readonly mouse: boolean

	/** Whether device pixel ratio >= 1.5 */
	readonly highDPI: boolean

	constructor() {
		if (typeof window !== 'undefined') {
			DOMEvents.on(window, 'resize', () => {
				this.pad = window.innerWidth <= 1024
				this.phone = window.innerWidth <= 768
				this.width = window.innerWidth
				this.portrait = window.innerHeight >= window.innerWidth
			})
		}

		this.mouse = typeof matchMedia === 'function' ? matchMedia('(hover: hover)').matches : true
		this.touch = !this.mouse
		this.highDPI = typeof devicePixelRatio !== 'undefined' && devicePixelRatio >= 1.5
	}
}


/** To dynamically compute device width, and query for mouse or touch. */
export const device = new Device()
