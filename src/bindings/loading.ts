import {Binding, Part, PartCallbackParameterMask} from 'lupos'
import {fade, TransitionResult, render, html} from 'lupos.html'
import {Loader} from '../components/loader'


export interface LoadingOptions {

	/** Loader size, default value is `18`. */
	size: number

	/** Loader stroke size, default value is `3`. */
	strokeSize: number

	/** How many round per second. */
	speed: number

	/** 
	 * Transition for loader element.
	 * Default value is `fade()`.
	 */
	transition: TransitionResult | undefined
}


const DEFAULT_LOADING_OPTIONS: LoadingOptions = {
	size: 18,
	strokeSize: 3,
	speed: 0.6,
	transition: /*#__PURE__*/fade(),
}


/** 
 * A `:loading` binding will show a `<Loader>` and cover current element when value is true like.
 * Note element to apply `:loading` should not be `static` position.
 * 
 * `:loading=${isLoading, ?options}`
 */
export class loading implements Binding, Part {

	readonly el: Element

	protected options: LoadingOptions = DEFAULT_LOADING_OPTIONS
	protected value: boolean = false
	protected rendering: boolean = false
	protected loader: Loader | null = null

	constructor(el: Element) {
		this.el = el
	}

	async afterConnectCallback() {
		if (this.value && !this.loader && !this.rendering) {
			this.loader = await this.renderLoader()
			this.loader.appendTo(this.el)
		}
	}

	beforeDisconnectCallback(param: PartCallbackParameterMask | 0): Promise<void> | void {
		if (this.loader) {
			if (param & PartCallbackParameterMask.MoveImmediately) {
				this.loader.remove()
				this.loader = null
			}
			else {
				return this.loader.remove(true)!.then(() => {
					this.loader = null
				})
			}
		}
	}

	async update(value: any, options: Partial<LoadingOptions> = {}) {
		value = Boolean(value)

		if (value === this.value) {
			return
		}

		this.value = value
		this.options = {...DEFAULT_LOADING_OPTIONS, ...options}

		if (this.value) {
			if (!this.loader && !this.rendering) {
				this.loader = await this.renderLoader()
				this.loader.appendTo(this.el)
			}
		}
		else {
			if (this.loader) {
				this.loader.remove(true)
				this.loader = null
			}
		}
	}

	private async renderLoader(): Promise<Loader> {
		this.rendering = true

		let loaderRendered = render(html`
			<Loader
				.size=${this.options.size}
				.strokeSize=${this.options.strokeSize}
				.speed=${this.options.speed}
				.asCover
				?:transition=${this.options.transition, this.options.transition!}
			/>
		`)

		await loaderRendered.connectManually()
		this.rendering = false

		return loaderRendered.getAs(Loader)!
	}
}