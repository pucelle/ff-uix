import {role} from '../bindings/role'
import {fade, css, html, RenderResult, TemplateResult, CompiledTemplateResult} from 'lupos.html'
import {AnimationFrame} from 'lupos'
import {Dropdown} from './dropdown'
import {ListItem, List} from './list'
import {Popup} from './popup'
import {Icon} from './icon'
import {popup} from '../bindings/popup'
import {AnchorPosition, t} from 'ff-kit'
import {IconClose, IconDown} from '../icons'
import {DOMScroll} from '../tools'


interface SelectEvents<T> {

	/** 
	 * Fire after selected value changed.
	 * Only user interaction can cause `change` event get triggered.
	 */
	change: ((value: T) => void) | ((value: T[]) => void)
}


/** 
 * `<Select>` works just like html `<select>` element, supports single or multiple option selection.
 * 
 * Use it like:
 * `<Select .data=${[{text, icon?, tip?}]} .value=${[ItemOfData]}>`
 * 
 * `<Select>` doesn't support custom item renderer, you may extend it to a new class to implement.
 */
export class Select<T = any, M extends boolean = boolean, E = {}> extends Dropdown<E & SelectEvents<T>> {
	
	static override style = css`
		.select{
			display: inline-flex;
			vertical-align: top;
			width: calc(20em + 20px);
			height: 2em;
			padding: 0.2em 0;
			background: var(--input-background);
			justify-content: space-between;
			align-items: center;
			cursor: pointer;
			box-shadow: inset 0 -1px 0 0 var(--border-color);

			&:hover, &:focus, &:focus-within, &.opened{
				.select-dropdown-icon{
					color: var(--primary-color);
				}
			}

			&.cant-input .select-input{
				cursor: inherit;
			}
		}

		.select-dropdown-icon{
			margin: 0 0.2em;
		}

		.select-clear-icon{
			margin: 0 0.2em;

			&:hover, &:focus{
				color: var(--primary-color);
			}
		}
	
		.select-display, .select-input{
			flex: 1;
			min-width: 0;
			padding: 0 0 0 0.6em;
			height: 100%;
			line-height: 100%;
			border: none;
			background: transparent;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			box-shadow: none;
		}

		.select-display{
			display: flex;
			align-items: center;
		}
		
		/** Ensure to inherit <Input> element. */
		.select-input{
			color: inherit;
			font-family: inherit;
			font-size: inherit;
			font-weight: inherit;
			font-style: inherit;
			text-align: inherit;
			line-height: inherit;
		}

		.select-placeholder{
			opacity: 0.5;
		}
	
		.select-popup{
			padding: 0;
			border-radius: 0;
		}

		.select-list{
			border-bottom: none;

			.list-item{
				padding-right: 0.15em;
				border-bottom: none;
			}
		}
	`


	override trigger: 'click' | 'contextmenu' | undefined = 'click'
	override position: AnchorPosition | undefined = 'bl'
	override showDelay: number | undefined = 0
	override hideDelay: number | undefined = 0
	override gaps: number | number[] | undefined = 0
	
	/** Whether shows triangle. Default value is `false`. */
	triangle: boolean = false

	/** 
	 * Whether can select multiple items.
	 * Default value is `false`.
	 */
	multiple: M = false as M

	/** Whether can input to search from all option text. */
	searchable: boolean = false

	/** Placeholder for search input. */
	placeholder: string = ''

	/** Input text data list. */
	data: ListItem<T>[] = []
	
	/** Renderer to render list item to content. */
	contentRenderer: ((item: ListItem<T>) => RenderResult) | null = null

	/** Current selected value or values. */
	value: M extends true ? T[] | null : T | null = null

	/** Accessible label for the select control. */
	ariaLabel: string | null = null

	/** Additional CSS classes for the popup element, separate from the select trigger. */
	popupClass: string = ''

	/** 
	 * Whether close pop-up content after selected any item.
	 * If omitted as `null`, equals `true` when single selection, `false` otherwise.
	 */
	hideAfterSelected: boolean | null = null

	/** The element of popup component. */
	protected popupEl: HTMLElement | null = null

	/** Input element to input text to filter list items. */
	protected inputRef: HTMLInputElement | null = null

	/** List element. */
	protected listEl: HTMLElement | null = null

	/** Inputted text at input element to filter list items. */
	protected inputtedText: string = ''

	/** Whether in editing mode, in which mode you can input text to filter list items. */
	protected editing: boolean = false

	/** While editing, the input owns the combobox state. */
	override get ariaExpanded(): boolean {
		return !this.editing
	}

	protected override async onPopupOpenedChange(opened: boolean) {
		super.onPopupOpenedChange(opened)

		// End editing after closed popup.
		if (!opened && this.editing) {
			this.endEditing()
		}

		// Focus the search field once the trigger has updated.
		else if (opened) {
			await this.untilUpdated()
			this.mayFocusInput()
		}
	}

	/** Wait for alignment to set the popup's final height before scrolling. */
	protected override onPopupWillAlign() {
		this.syncPopupWidth()
		AnimationFrame.requestNext(() => {
			if (this.opened && this.listEl && !List.from(this.listEl)?.keyboardItem) {
				this.scrollToViewSelectedItem()
			}
		})
	}

	/** Sync popup width with select element. */
	protected syncPopupWidth() {
		if (this.popupEl) {
			this.popupEl.style.minWidth = String(this.el.offsetWidth) + 'px'
		}
	}

	protected override render() {
		return html`
			<template class="dropdown select"
				role=${this.editing ? 'group' : 'combobox'}
				tabindex=${this.editing ? null : '0'}
				aria-label=${this.editing ? null : this.ariaLabel}
				aria-controls=${!this.editing && this.opened ? 'select-list-' + this.iid : null}
				:class.opened=${this.opened}
				:class.cant-input=${!this.searchable}
				:popup=${this.renderPopup, this.popupOptions}
				:ref.binding=${this.binding}
				@keydown.capture=${this.onTriggerKeyDown}
				@click=${this.onClick}
			>
				${this.renderDisplayOrInput()}

				<lu:if ${this.inputtedText}>
					<Icon class="select-clear-icon" .code=${IconClose}
						:role="button" aria-label=${t('clear_search')}
						@click.stop=${this.clearInputtedText}
					/>
				</lu:if>
				<lu:else>
					<Icon class="dropdown-icon select-dropdown-icon" .code=${IconDown} />
				</lu:else>
			</template>
		`
	}

	protected renderDisplayOrInput(): TemplateResult | string | number {
		if (this.editing) {
			return html`
				<input type="text" autofocus
					class="select-input"
					role="combobox"
					aria-label=${this.ariaLabel}
					aria-autocomplete="list"
					aria-expanded=${String(this.opened)}
					aria-controls=${this.opened ? 'select-list-' + this.iid : null}
					autocomplete="chrome-off"
					:ref=${this.inputRef}
					.value=${this.inputtedText}
					.placeholder=${this.placeholder}
					@input=${this.onInput}
				>
			`
		}
		else {
			let display = this.renderDisplay()

			return html`
				<div
					class="select-display"
					:class.select-placeholder=${!display}
					@click=${this.onClick}
				>
					${display || this.placeholder}
				</div>
			`
		}
	}

	protected override renderPopup() {
		let data = this.getFilteredData()

		return html`
			<Popup class="select-popup"
				:class=${this.popupClass}
				.triangle=${false}
				:ref.el=${this.popupEl}
				:transition=${fade()}
				@keydown.native=${this.onTriggerKeyDown}
			>
				<List class="select-list"
					id=${'select-list-' + this.iid}
					.role="listbox"
					aria-label=${this.ariaLabel}
					:ref.el=${this.listEl}
					.selectable
					.data=${data}
					.contentRenderer=${this.contentRenderer}
					.selected=${this.getSelected()}
					.multipleSelect=${this.multiple}
					.keyComeFrom=${this.editing ? this.inputRef : this.el}
					.navigateFromSelected
					@select=${this.onSelected}
				/>
			</>
		`
	}

	/** Get selected list. */
	protected getSelected(): T[] {
		if (this.multiple) {
			return this.value as T[] ?? []
		}
		else {
			return this.value === null
				? []
				: [this.value as T]
			}
	}

	/** Render text display to represent currently selected. */
	protected renderDisplay(): RenderResult | null {
		let filteredData: ListItem<T>[] = []

		if (this.multiple) {
			if (Array.isArray(this.value)) {
				filteredData = this.data.filter(item => (this.value as T[]).includes(item.value!))
			}
		}
		else {
			if (this.value !== null) {
				filteredData = this.data.filter(item => item.value === this.value)
			}
		}

		let displays = filteredData.map(item => this.renderItemContent(item))
		if (displays.length === 0) {
			return null
		}

		if (typeof displays[0] === 'string') {
			return displays.join('; ')
		}
		else {
			return displays as TemplateResult[] | CompiledTemplateResult[]
		}
	}

	/** Render content or text for select display. */
	protected renderItemContent(item: ListItem<T>): RenderResult | undefined {
		return this.contentRenderer ? this.contentRenderer(item) : item.content ?? item.text
	}

	/** Keep the open list in sync with the search text. */
	protected getFilteredData(): ListItem<T>[] {
		if (this.searchable && this.inputtedText) {
			let lowerSearchWord = this.inputtedText.toLowerCase()
			return this.data.filter(item => item.text?.toLowerCase().includes(lowerSearchWord))
		}
		else {
			return this.data
		}
	}

	/** Capture Escape before the list consumes keys from the search input. */
	protected override async onTriggerKeyDown(e: KeyboardEvent) {
		// Let the list commit its highlighted option before the trigger can toggle.
		if (e.key === 'Enter' && this.opened && this.listEl && List.from(this.listEl)?.keyboardItem) {
			return
		}

		if (e.key !== 'Escape') {
			super.onTriggerKeyDown(e)
			return
		}

		if (!this.opened || e.defaultPrevented || e.isComposing) {
			return
		}

		e.preventDefault()
		e.stopPropagation()
		this.opened = false
		this.clearInputtedText()

		// The trigger regains its tab stop after the search field is removed.
		await this.untilUpdated()
		if (this.connected && !this.opened) {
			this.el.focus()
		}
	}

	protected onClick() {
		if (this.searchable && !this.editing) {
			this.startEditing()
		}
	}

	protected onSelected(this: Select, selected: readonly T[]) {
		this.value = this.multiple ? selected : selected[0] ?? null

		let hideAfterSelected = this.hideAfterSelected ?? !this.multiple
		if (hideAfterSelected) {
			this.opened = false
		}
		
		this.fire('change', this.value)
	}

	protected async startEditing() {
		this.inputtedText = ''
		this.editing = true
	}

	protected endEditing() {
		this.editing = false
	}

	protected mayFocusInput() {
		if (this.editing && this.inputRef) {
			this.inputRef.focus()
		}
	}
	
	/** Show the starting option whether the list or popup handles scrolling. */
	protected scrollToViewSelectedItem() {
		let selectedItem = this.listEl?.querySelector<HTMLElement>('.list-item.selected')
		if (selectedItem) {
			DOMScroll.scrollToView(selectedItem)
		}
	}

	protected onInput() {
		this.inputtedText = this.inputRef!.value
		this.opened = true
	}

	protected clearInputtedText() {
		this.inputtedText = ''
	}

	/** Focus on input field. */
	focus() {
		this.inputRef?.focus()
	}

	/** Select all input text. */
	select() {
		this.inputRef?.select()
	}
}
