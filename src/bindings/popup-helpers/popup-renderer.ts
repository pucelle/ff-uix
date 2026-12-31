import {AwaitBlock} from 'lupos'
import {PrimitiveRenderResult, RenderedComponentLike, RenderResult} from 'lupos.html'


/** Represents a popup host whose root component may arrive asynchronously. */
export class PopupRenderer extends RenderedComponentLike {

	/** Called after the current result is installed, including an empty result. */
	onContent: (() => void) | null = null

	/** Called before the previous popup is cleared while a replacement loads. */
	onPending: (() => void) | null = null

	/** The subscription shared across asynchronous renders of this host. */
	private request?: AwaitBlock<PrimitiveRenderResult>

	/** Whether the root popup is still loading. */
	private pending = false

	/** Returns synchronous content directly and defers publication of asynchronous results. */
	protected override render(): RenderResult {
		this.cancelPending()

		let result = super.render()
		if (!(result instanceof Promise)) {
			return result
		}

		this.pending = true

		this.request ??= new AwaitBlock<PrimitiveRenderResult>(
			value => this.resolveContent(value),
			error => {
				console.warn(error)
				this.resolveContent(null)
			}
		)

		this.request.render(result)
		this.onPending?.()

		return null
	}

	/** Installs the resolved root in the update queue without rerunning the renderer. */
	private resolveContent(value: PrimitiveRenderResult) {
		this.pending = false
		this.$contentSlot.update(value)
		this.notifyContent()
	}

	/** Called after the host connects its synchronous content. */
	protected override onUpdated() {
		super.onUpdated()
		this.notifyContent()
	}

	/** Reports the current root only after its renderer has settled. */
	notifyContent() {
		if (!this.pending) {
			this.onContent?.()
		}
	}

	/** Discards obsolete results before a new renderer or trigger takes ownership. */
	cancelPending() {
		this.request?.dispose()
		this.pending = false
	}

	/** Called before the host releases its popup and any outstanding subscription. */
	protected override onWillDisconnect() {
		this.cancelPending()
		super.onWillDisconnect()
	}
}
