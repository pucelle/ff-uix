import {css, html, Component, IN_SSR, fade, RenderResultRenderer} from 'lupos.html'
import {AnchorAligner, t, translations} from 'ff-kit'
import {DOMEvents, EventKeys, UpdateQueue} from 'lupos'
import {Input} from './input'
import {Textarea} from './textarea'
import {Icon} from './icon'
import {Button} from './button'
import {tooltip} from '../bindings/tooltip'
import {IconConfirm} from '../icons'


export interface DialogOptions {

	/** Dialog icon code on the left side. */
	icon?: string

	/** Dialog title. */
	title?: string

	/** Dialog message. */
	message?: RenderResultRenderer

	/** Dialog actions. */
	actions?: DialogAction[]

	/** Dialog list. */
	list?: string[]
}

export interface DialogAction {

	/** Indicates current action and to know which action button clicked. */
	value?: string

	/** Button text. */
	text: string

	/** Tooltip text or result. */
	tooltip?: RenderResultRenderer

	/** Action button becomes primary if set to `true`. */
	primary?: boolean

	/** Third action button of will be put on the left. */
	third?: boolean

	/** 
	 * Calls after clicked the action button.
	 * You may return `true` to interrupt dialog from closing,
	 * and return `null` or void to continue closing.
	 */
	handler?: () => Promise<boolean | null | void> | boolean | null | void
}

export interface PromptDialogOptions extends DialogOptions {

	/** Prompt input placeholder. */
	placeholder?: string

	/** Default input value. */
	defaultValue?: string | number

	/** Input type, same with `<input type=...>`. */
	inputType?: 'text' | 'password' | 'textarea'

	/** The input label on the left of dialog input. */
	fieldLabel?: string

	/** To validate current value, returns an error message, or `null` if passes. */
	validator?: (value: string) => string | null

	/** Submit the prompt value, and returns error if failed. */
	submitter?: (value: string) => Promise<string | null>
}

interface DialogItem {

	/** Current dialog options. */
	options: DialogOptions

	/** Resolved after any action button clicked. */
	resolve: (value: string | undefined) => void
}



/** 
 * `<Dialog>` renders blocking-level content on a overlay modal,
 * you must interact with it before continue.
 */
export class Dialog<E = {}> extends Component<E> {
	
	static override style = css`
		.dialog{
			z-index: 1000;
			width: 30em;
			position: fixed;
			border-radius: var(--popup-border-radius);
			box-shadow: 0 0 var(--popup-shadow-blur-radius) var(--popup-shadow-color);
			background: var(--background);
			max-width: 95%;
			max-height: 95%;
			padding: 0.6em 1.2em 1.2em;
			border: var(--popup-border-width) solid var(--border-color);
			--background: var(--popup-background);
		}

		.dialog-mask{
			position: fixed;
			z-index: 1000;
			left: 0;
			top: 0;
			width: 100%;
			height: 100%;
			background: rgba(0, 0, 0, 0.5);
		}

		.dialog-header{
			display: flex;
			font-size: calc(1em - 1px);
			padding-bottom: 0.4em;
			border-bottom: 1px solid var(--border-color);
			color: var(--heading-color);
		}

		.dialog-title{
			flex: 1;
			min-width: 0;
			padding: 0 1.2em 0 0;
			font-weight: bold;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		.dialog-content{
			display: flex;
			align-items: start;
			margin-top: 0.6em;
		}

		.dialog-left{
			margin-top: 0.1em;
			margin-right: 0.8em;
		}

		.dialog-right{
			flex: 1;
		}

		.dialog-message{
			flex: 1;
			min-width: 0;
			line-height: 1.4;
			padding: 0.2em 0;
			word-break: break-word;
		}

		.dialog-list{
			margin: 0.6em 0;
			line-height: 1.4;
			list-style-type: square;
			padding-left: 2em;
		}

		.dialog-actions{
			display: flex;
			justify-content: flex-end;
			margin-top: 1.2em;
			gap: 0.6em;
		}

		.dialog-action{}

		.dialog-third{
			margin-left: 0;
			margin-right: auto;
		}

		.dialog-input-container{
			display: flex;
			flex-direction: row;
			align-items: center;
			margin-bottom: 2em;
		}

		.dialog-input-label{
			margin-right: 1em;
			max-width: calc(50% - 1em);
		}

		.dialog-input{
			margin-top: 0.6em;
			margin-bottom: 0.6em;
			flex: 1;
		}
	`

	/** To contain both modal and mask. */
	declare static tagName: 'slot'


	/** The dialog el. */
	protected dialogEl!: HTMLElement

	/** Options for current dialog. */
	protected options: DialogOptions | null = null

	/** Also as a marker to know if current options are expired. */
	protected resolve: ((value: string | undefined) => void) | null = null

	/** Dialog stack, will show one by one. */
	protected stack: DialogItem[] = []

	/** Whether dialog opened. */
	protected opened: boolean = false

	constructor(el: HTMLElement = document.createElement('slot')) {
		super(el)
	}

	protected override render() {
		if (!this.options) {
			return null
		}

		return html`
			${this.renderMask()}
			${this.renderDialog()}
		`
	}

	protected renderMask() {
		return html`
			<div class="dialog-mask"
				:transition.global=${fade()}
			/>
		`
	}

	protected renderDialog() {
		let options = this.options!

		let descriptionId = typeof options.message === 'string' && options.message && !options.list?.length
			? 'dialog-message-' + this.iid
			: null

		return html`
			<div tabindex="0" autofocus class="dialog" role="dialog"
				aria-modal="true"
				aria-labelledby=${options.title ? 'dialog-title-' + this.iid : null}
				aria-describedby=${descriptionId}
				:ref=${this.dialogEl}
				:transition.global=${fade()}
			>
				<lu:if ${options.title}>
					<div class="dialog-header">
						<div class="dialog-title" id=${'dialog-title-' + this.iid}>
							${options.title}
						</div>
					</div>
				</lu:if>

				<div class="dialog-content">
					<lu:if ${options.icon}>
						<Icon class="dialog-left" .code=${options.icon!} />
					</lu:if>

					<div class="dialog-right">
						<div class="dialog-message" id=${'dialog-message-' + this.iid}>
							${this.renderMessage()}
						</div>

						<lu:if ${options.list && options.list.length > 0}>
							<ul class="dialog-list">
								${options.list!.map(text => html`<li>${text}</li>`)}
							</ul>
						</lu:if>
					</div>
				</div>

				${this.renderActions(options.actions)}
			</div>
		`
	}

	protected renderMessage() {
		let message = this.options!.message

		if (typeof message === 'function') {
			return message()
		}
		else {
			return message
		}
	}

	protected renderActions(actions: DialogAction[] | undefined) {
		if (!actions || actions.length === 0) {
			return null
		}

		return html`
			<div class="dialog-actions">${actions.map(action => html`
				<Button class="dialog-action"
					.primary=${!!action.primary}
					:class.dialog-third=${action.third}
					:tooltip=${action.tooltip ?? null, {position: 'b'}}
					@click=${() => this.onClickActionButton(action)}
				>
					${action.text}
				</Button>
			`)}</div>
		`
	}

	protected async onClickActionButton(action: DialogAction) {

		// Prevent from closing.
		if (action.handler) {
			let returned = action.handler()

			if (returned instanceof Promise) {
				returned = await returned
			}

			if (returned === true) {
				return
			}
		}

		if (this.resolve) {
			this.resolve(action.value)
			this.resolve = null
		}

		if (this.stack.length > 0) {
			let item = this.stack.shift()!
			this.applyOptions(item.options, item.resolve)
		}
		else {
			this.hide()
		}
	}

	protected override onConnected() {
		super.onConnected()

		if (!IN_SSR) {
			DOMEvents.on(window, 'resize', this.onWindowResize, this)

			UpdateQueue.untilComplete().then(() => {
				if (this.connected) {
					this.toCenter()
				}
			})
		}
	}

	protected override onWillDisconnect() {
		super.onWillDisconnect()

		if (!IN_SSR) {
			DOMEvents.off(window, 'resize', this.onWindowResize, this)
		}
	}

	protected onWindowResize() {
		this.toCenter()
	}

	protected toCenter() {
		if (!this.dialogEl) {
			return
		}
		
		new AnchorAligner(this.dialogEl, {position: 'c'}).alignTo(document.documentElement)
	}

	/** Apply options as current options. */
	protected applyOptions(options: DialogOptions, resolve: (value: string | undefined) => void) {
		this.options = options
		this.resolve = resolve
	}

	/** Add an option to stack. */
	async addOptions(options: DialogOptions): Promise<string | undefined> {
		let {promise, resolve} = Promise.withResolvers<string | undefined>()

		if (this.resolve) {
			this.stack.push({
				options,
				resolve,
			})
		}
		else {
			this.applyOptions(options, resolve)
			this.show()
		}

		return promise 
	}

	protected onDOMKeyDown(e: KeyboardEvent) {
		let key = EventKeys.getShortcutKey(e)
		if (key === 'Enter') {
			e.stopImmediatePropagation()
			this.triggerAction('ok')
		}
		else if (key === 'Escape') {
			e.stopImmediatePropagation()
			this.triggerAction('cancel')
		}
	}

	/** Show current dialog. */
	show() {
		if (this.opened) {
			return
		}

		this.opened = true
		DOMEvents.on(document, 'keydown', this.onDOMKeyDown, this)
		this.appendTo(document.body)
	}

	/** Hide current dialog. */
	hide() {
		if (!this.opened) {
			return
		}

		this.opened = false
		DOMEvents.off(document, 'keydown', this.onDOMKeyDown, this)
		this.remove(true)
	}

	/** Trigger specified action manually. */
	triggerAction(value: string) {
		if (!this.options || !this.options.actions) {
			return
		}

		let action = this.options.actions.find(action => action.value === value)
		if (action) {
			this.onClickActionButton(action)
		}
	}
}


export class QuickDialog {

	protected dialog!: Dialog

	protected addOptions(options: DialogOptions) {
		if (!this.dialog) {
			this.dialog = new Dialog()
		}

		return this.dialog.addOptions(options)
	}

	/** Show default type dialog or add it to dialog stack. */
	show(message: RenderResultRenderer, options: DialogOptions = {}): Promise<string | undefined> {
		return this.addOptions({
			message,
			actions: [{value: 'ok', text: t('ok')}],
			...options,
		})
	}

	/** 
	 * Show confirm type dialog or add it to dialog stack.
	 * Have 'ok' and 'cancel' action by default.
	 */
	confirm(message: RenderResultRenderer, options: DialogOptions = {}): Promise<string | undefined> {
		return this.addOptions({
			icon: IconConfirm,
			message,
			actions: [
				{value: 'cancel', text: t('cancel')},
				{value: 'ok', text: t('ok'), primary: true},
			],
			... options,
		})
	}

	/** 
	 * Show prompt type dialog or add it to dialog stack.
	 * Have 'ok' and 'cancel' action by default.
	 */
	async prompt(message: RenderResultRenderer, options: PromptDialogOptions = {}): Promise<{
		promise: Promise<string | undefined>
		setErrorMessage: (errorMessage: string | null) => void
	}> {

		let value: string = options.defaultValue ? String(options.defaultValue) : ''
		
		let messageOverwritten = () => html`
			${typeof message === 'function' ? message() : message}

			<div class="dialog-input-container">
				<lu:if ${options.fieldLabel}>
					<div class="dialog-input-label">
						${options.fieldLabel}
					</div>
				</lu:if>

				<lu:if ${options.inputType === 'textarea'}>
					<Textarea class="dialog-input" 
						.placeholder=${options.placeholder ?? ''}
						.validator=${options.validator ?? null}
						.value=${value}
					/>
				</lu:if>
				<lu:else>
					<Input class="dialog-input" 
						.placeholder=${options.placeholder ?? ''}
						.validator=${options.validator ?? null}
						.type=${options.inputType as 'text' | 'password' | 'text'}
						.value=${value}
					/>
				</lu:else>
			</div>
		`

		let promise = this.addOptions({
			message: messageOverwritten,
			actions: [
				{value: 'cancel', text: t('cancel')},
				{value: 'ok', text: t('ok'), primary: true, async handler() {

					// Directly clicked OK without inputting.
					if (!input.touched || input.valid === false) {
						input.touched = true
						return true
					}

					// Submit failed, prevent prompt closing.
					if (options.submitter) {
						let errorMessage = await options.submitter(input.value)
						if (errorMessage) {
							input.errorMessage = errorMessage
							return true
						}
					}

					return null
				}},
			],
			...options,
		})

		await this.dialog.untilUpdated()
		let input: Input | Textarea = Component.from(this.dialog.el.querySelector('.input')!) as Input | Textarea
		input.focus()
		input.select()

		input.on('submit', () => {
			this.dialog.triggerAction('ok')
		})

		let setErrorMessage = (errorMessage: string | null) => {
			input.errorMessage = errorMessage
		}

		let valuePR = Promise.withResolvers<string | undefined>()

		promise.then((btn: string | undefined) => {
			if (btn === 'ok') {
				valuePR.resolve(input.value)
			}
			else {
				valuePR.resolve(undefined)
			}
		})
		
		return {
			promise: valuePR.promise,
			setErrorMessage,
		}
	}

	/** Hide dialog force before user clicking any action button. */
	hide() {
		this.dialog.hide()
	}
}


/** A quick global API to show dialogs. */
export const dialog = /*#__PURE__*/(() => {
	let d = new QuickDialog()

	/** Default transitions for `<Dialog>`. */
	translations.addData('en', {
		ok: 'OK',
		cancel: 'Cancel',
		yes: 'Yes',
		no: 'No',
	})

	return d
})()
