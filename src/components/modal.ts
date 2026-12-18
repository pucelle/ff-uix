import {css, html, Component, IN_SSR, RenderResult, fade, RenderResultRenderer} from 'lupos.html'
import {AnchorAligner, AnchorAlignerOptions, t} from 'ff-kit'
import {DOMModifiableEvents, UpdateQueue} from 'lupos'
import {Icon} from './icon'
import {IconClose} from '../icons'
import {Button} from './button'
import {tooltip} from '../bindings/tooltip'
import {role} from '../bindings/role'
import {Router} from './router'
import {device} from '../tools'


export interface ModelAction {

	/** Button text. */
	text: string

	/** Tooltip text or result. */
	tooltip?: RenderResultRenderer

	/** Action button becomes primary if set to `true`. */
	primary?: boolean

	/** Third action button of will be put on the left. */
	third?: boolean

	/** Whether enable the action button. */
	disabled?: boolean

	/** 
	 * Calls after clicked the action button.
	 * You may return `true` to interrupt model from closing,
	 * and return `null` or `void` to continue closing.
	 */
	handler?: () => Promise<boolean | null | void> | boolean | null | void
}


export interface ModelEvents {

	/** On user manually close the modal. */
	close: () => void
}


/** 
 * `<Modal>` displays blocking-level content and help to
 * complete a child task on a popup modal.
 */
export class Modal<E = {}> extends Component<E & ModelEvents> {

	static override style = css`
		.modal{
			position: fixed;
			display: flex;
			flex-direction: column;
			z-index: 1000;	/* Same with popup. */
			border-radius: var(--popup-border-radius);
			box-shadow: 0 0 var(--popup-shadow-blur-radius) var(--popup-shadow-color);
			background: var(--background);
			border: var(--popup-border-width) solid var(--border-color);
			max-width: calc(100dvw - 3em);
			max-height: calc(100dvh - 3em);
			overflow: hidden;
			--background: var(--popup-background);
		}

		.modal-mask{
			position: fixed;
			z-index: 1000;
			left: 0;
			top: 0;
			width: 100%;
			height: 100%;
			background: rgba(0, 0, 0, 0.75);
		}

		.modal-header{
			display: flex;
			flex-direction: row;
			align-items: center;
			flex: none;
			font-size: calc(1em - 1px);
			padding-left: 1.2em;
			border-bottom: 1px solid var(--border-color);
			color: var(--heading-color);
		}

		.modal-title{
			flex: 1;
			min-width: 0;
			line-height: 2.8;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		.modal-close{
			display: flex;
			align-self: stretch;
			margin-top: 0;
			width: 3.5em;
			cursor: pointer;

			&:hover, &:focus{
				color: var(--primary-color);
			}

			&:active{
				transform: translateY(1px);
			}
		}

		.modal-content{
			flex: 1;
			min-height: 0;
			display: flex;
			flex-direction: column;
			overflow-y: auto;
			padding: 1.2em;
		}
		
		.modal-actions{
			display: flex;
			flex-direction: row;
			justify-content: end;
			align-items: center;
			padding: 1.2em;
			gap: 0.6em;
		}

		.modal-action{
			font-size: calc(1em - 1px);
		}

		.modal-third{
			margin-right: auto;
		}

		@media (max-width: 768px) {
			.modal{
				max-width: 100dvw;
				max-height: 100dvh;
				border-bottom-left-radius: 0;
				border-bottom-right-radius: 0;
			}

			.modal-close{
				width: 3.4em;

				svg{
					width: 32px;
					height: 32px;
				}

				line{
					vector-effect: non-scaling-stroke;
				}
			}
		}
`

	/** To contain both modal and mask. */
	declare static tagName: 'slot'


	/** Modal title. */
	title: string = ''

	/** 
	 * Whether modal opened.
	 * Can specified as `true` to auto-show modal after it created.
	 */
	opened: boolean = false

	/** 
	 * If `true`, will quickly hide current modal after clicking
	 * modal mask or pressing `Escape` key.
	 */
	quickHidden: boolean = false

	/** Model actions. */
	actions: ModelAction[] | null = null

	/** If specified as `true`, means should exit hash after disconnected. */
	hashed: boolean = false

	protected hashCache: string | null = null
	protected modalEl!: HTMLElement

	constructor(el: HTMLElement = document.createElement('slot')) {
		super(el)
	}

	protected override render() {
		return html`
			<template>
				${this.renderMask()}
				${this.renderModal()}
			</template>
		`
	}

	protected renderMask() {

		// Click to stop because we don't want some click-to-pop
		// tips get closed after clicking the mask.

		return html`
			<div class="modal-mask"
				:transition.global=${fade()}
				@click.stop=${this.onClickMask}
				@mousedown.stop=${() => {}}
			/>
		`
	}

	protected renderModal() {
		return html`
			<div tabindex="0" autofocus class="modal" role="dialog"
				aria-modal="true"
				aria-labelledby=${this.title ? 'modal-title-' + this.iid : null}
				:ref=${this.modalEl}
				:transition.global=${fade()}
			>
				${this.renderHeader()}
				${this.renderContent()}
				${this.renderActions()}
			</div>
		`
	}

	protected renderHeader() {
		return html`
			<div class="modal-header">
				<div class="modal-title" id=${'modal-title-' + this.iid}>${this.title}</div>
				${this.renderHeaderActions()}
				<Icon class="modal-close"
					:role="button" aria-label=${t('close')}
					.code=${IconClose}
					@click=${this.hide}
					@mousedown.stop=${() => {}}
				/>
			</div>
		`
	}

	/** Render optional actions between the title and close button. */
	protected renderHeaderActions(): RenderResult {
		return null
	}

	protected onClickMask() {
		if (this.quickHidden) {
			this.hide()
		}
	}

	/** Can be overwritten. */
	protected renderContent(): RenderResult {
		return html`
			<div class="modal-content">
				<slot />
			</div>
		`
	}

	/** Render action buttons, can be overwritten. */
	protected renderActions(): RenderResult {
		if (!this.actions) {
			return null
		}

		return html`
			<div class="modal-actions">
			${
				this.actions.map(action => html`
					<Button class="modal-action"
						.primary=${!!action.primary}
						:class.modal-third=${action.third}
						:tooltip=${action.tooltip ?? null, {position: 'b'}}
						?disabled=${action.disabled}
						@click=${() => this.onClickActionButton(action)}
					>
						${action.text}
					</Button>
				`)
			}
			</div>
		`
	}

	protected async onClickActionButton(action: ModelAction) {

		// Prevent from closing.
		if (action.handler) {
			let returned = action.handler.call(this)

			if (returned instanceof Promise) {
				returned = await returned
			}

			if (returned === true) {
				return
			}
		}

		this.hide()
	}

	protected override onReady() {
		super.onReady()

		if (this.opened) {
			this.doShow()
		}
	}

	protected override onConnected() {
		super.onConnected()

		// Make it becomes open it if rendered.
		if (!this.opened) {
			this.opened = true
			this.doShow()
		}

		if (this.quickHidden) {
			DOMModifiableEvents.on(document, 'keydown', ['Escape'], this.hide, this)
		}

		if (!IN_SSR) {
			UpdateQueue.untilComplete().then(() => {
				if (this.connected) {
					this.align()
				}
			})
		}
	}

	protected override onUpdated() {
		super.onUpdated()

		if (this.hashed) {
			this.hashCache = Router.current?.hash ?? null
		}
	}

	protected override onWillDisconnect() {
		super.onWillDisconnect()
		
		if (this.opened) {
			this.opened = false
			this.doHide()
		}

		if (this.quickHidden) {
			DOMModifiableEvents.off(document, 'keydown', this.hide, this)
		}

		if (this.hashed && this.hashCache && this.hashCache === Router.current?.hash) {
			Router.current?.redirectTo('#' + Router.current.pageHash)
		}
	}

	protected align() {
		if (!this.modalEl) {
			return
		}

		let options: Partial<AnchorAlignerOptions> = device.phone
			? {position: 'b-b', gaps: 0, edgeGaps: 0, flipDirection: 'none'}
			: {position: 'c'}

		new AnchorAligner(this.modalEl, options).alignTo(document.documentElement)
	}

	/**
	 * To show the modal immediately.
	 * You may also instantiate and append to `body` if you want
	 * to render `<Modal>` as a child content.
	 */ 
	show() {
		if (this.opened) {
			return
		}

		this.opened = true
		this.doShow()
	}

	protected doShow() {
		this.appendTo(document.body)
	}

	hide(this: Modal) {
		if (!this.opened) {
			return
		}

		this.opened = false
		this.doHide()
		this.fire('close')
	}

	/** Do hide action. */
	protected doHide() {
		this.remove(true)
	}
}
