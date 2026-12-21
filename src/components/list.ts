import {css, Component, html, RenderResult, RenderResultRenderer, fold, TemplateResult} from 'lupos.html'
import {DOMEvents, EventKeys, Observed, UpdateQueue, effect, watch, PerFrameTransitionEasingName} from 'lupos'
import {ListItemNavigator} from './list-helpers/list-item-navigator'
import {Icon} from './icon'
import {tooltip, TooltipOptions} from '../bindings/tooltip'
import {contextmenu} from '../bindings/contextmenu'
import {PopupOptions} from '../bindings/popup'
import {scrollTo, ScrollToOptions} from '../bindings/scroll-to'
import {IconChecked, IconTriangleRight} from '../icons'
import {DOMScroll} from '../tools'
import {PartialRepeat} from './partial-repeat'
import {CSSUtils, ScrollUtils} from 'ff-kit'


/** List item and index. */
export interface ItemPath<T> {
	item: ListItem<T>
	index: number
}


/** 
 * Base type of list item.
 * If data struct you have is absolutely different with this,
 * you may declare a class to implement this.
 */
export interface ListItem<T = any> extends Observed {

	/** 
	 * Unique value to identify current item.
	 * If is `undefined`, will render it as splitter.
	 */
	value?: T

	/** 
	 * List item text.
	 * If list should support searching, you should specify this text.
	 */
	text?: string

	/** 
	 * Render result to show as list content.
	 * Note it doesn't support searching.
	 */
	content?: RenderResult

	/** 
	 * List item icon type.
	 * Can be empty string to make it not show icon, but have a icon placeholder.
	 */
	icon?: string

	/** Tooltip content to show as tooltip when mouse hover. */
	tooltip?: RenderResultRenderer

	/** 
	 * Child items to render subsection list.
	 * Can insert an empty object `{}` to represent a splitter.
	 * If any element have child, all siblings should provide an empty list as children.
	 */
	children?: ListItem<T>[]
}

export interface ListEvents {

	/** 
	 * Fires after selected items changed.
	 * Only user interaction can cause `select` event get triggered.
	 */
	'select': (selected: ReadonlyArray<any>) => void

	/** Fires after clicked a list item. */
	'click-item': (clicked: any) => void
}


/** 
 * `<List>` renders data items as a list,
 * and supports sub list.
 * Otherwise it provides single or multiple selection,
 * and direction key navigation.
 * 
 * Use it like:
 * `<List .data=${[{text, icon?, tip?}]}>` or
 * `<List .data=${[...]} .itemRenderer=${(item) => html`...`}>`
 */
export class List<T = any, E = {}> extends Component<E & ListEvents> {

	/** Walk item and all descendant items recursively. */
	static *walkItems<T>(item: ListItem<T>): Iterable<ListItem<T>> {
		yield item

		if (item.children) {
			for (let child of item.children) {
				if (child.hasOwnProperty('value')) {
					yield* List.walkItems(child as ListItem<T>)
				}
			}
		}
	}

	static override style = css`
		.list{
			display: block;
		}

		.list-splitter{
			height: 1px;
			/* --border-color-light */
			background: color-mix(in srgb, var(--border-color) 50%, var(--background));
			margin: 2px 0;
		}

		/* Contains list item and subsection. */
		.list-item-container{}
		
		.list-item{
			position: relative;
			display: flex;
			align-items: stretch;
			cursor: pointer;

			&:hover{
				background: var(--hover-background);
			}

			&.selected{
				background: var(--selected-background);
			}

			&.popped, &:focus-visible{
				background: var(--hover-background);
			}

			&.arrow-selected{
				background: var(--hover-background);
			}
		}

		.list-indents{
			visibility: hidden;
		}

		.list-toggle-placeholder{
			display: flex;
			width: 2em;
			margin-right: -0.5em;
			opacity: 0.7;
			justify-content: center;
			align-items: center;
		}

		.list-toggle-icon{
			transition: transform 0.2s ease-out;
		}

		.list-icon{
			margin-right: 0.2em;
			display: flex;
			justify-content: center;
			align-items: center;
		}

		.list-row{
			flex: 1;
			min-width: 0;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			text-decoration: none;
			padding: 0.4em 0.6em;

			&:has(> *){
				display: flex;
				align-items: center;
			}
		}

		.list-selected-icon{
			display: flex;
			margin: auto 0.2em auto 0.4em;
		}

		.list-partial-repeat{}
		.list-subsection{}

		@media (prefers-reduced-motion: reduce) {
			.list-toggle-icon{
				transition: none;
			}
		}
`


	/** 
	 * Whether each item is selectable, only available for `selection` mode.
	 * Default value is `false`.
	 */
	selectable: boolean = false

	/** 
	 * Whether can select multiple items, only available for `selection` mode.
	 * Default value is `false`.
	 */
	multipleSelect: boolean = false

	/** 
	 * Whether can select directory.
	 * If specifies as `false`, items have children will not be selected.
	 * Default value is `true`.
	 */
	dirSelectable: boolean = true

	/** Each indent padding, can be pixel number, or string em value.*/
	indentSize: number | string = '1.5em'

	/** Start indent size, can be pixel number, or string em value. */
	startIndentSize: number | string = 0

	/** Input data list. */
	data: ListItem<T>[] = []

	/** 
	 * Renderer to render list item to content.
	 * By default it renders `content` or `text` of item.
	 */
	contentRenderer: ((item: ListItem<T>) => RenderResult) | null = null

	/** Indicates currently selected values. */
	selected: T[] = []

	/** Override the list's automatically chosen accessibility role. */
	role: 'list' | 'listbox' | 'tree' | null = null

	/** Semantic role matching selection and hierarchical content. */
	protected get listRole(): 'list' | 'listbox' | 'tree' {
		return this.role ?? (this.data.some(item => item.children?.length)
			? 'tree'
			: this.selectable ? 'listbox' : 'list')
	}

	/** Currently expanded items. */
	expanded: T[] = []

	/** If provided, will start partial rendering for large list. */
	partialRenderingScrollerSelector: string | null = null

	/** Input or trigger that keeps focus while navigating this list. */
	keyComeFrom: HTMLElement | null | (() => HTMLElement | null) = null

	/** Start arrow navigation from the first selected option in the displayed list. */
	navigateFromSelected: boolean = false

	/** Reveal the first selection when the list opens. */
	autoScrollSelected: boolean = false

	/** Tooltip options for list item tooltip. */
	tooltipOptions: Partial<TooltipOptions> = {}

	/** 
	 * Specifies whether should expand first selected item after selected changed.
	 * Can only work in single selection mode.
	 * 
	 * - once: Only once after first time selected.
	 * - always: Always after first selection changed.
	 * - none: not expand.
	 */
	autoExpanded: 'once' | 'always' | 'none' = 'none'

	/** Keyboard position shared by input navigation and focused rows. */
	protected readonly keyNavigator = new ListItemNavigator<T>()

	/** For only latest expanded or collapsed can play transition. */
	protected latestExpandedOrCollapsed: T | null = null

	/** Whether arrow navigation is active on the external control. */
	protected inKeyNavigating: boolean = false

	/** The highlighted item that Enter would activate from the external control. */
	get keyboardItem(): ListItem<T> | undefined {
		return this.inKeyNavigating ? this.keyNavigator.current : undefined
	}

	/** Keep the navigator on the current data and expansion arrays. */
	@effect
	protected applyKeyNavigatorProperties() {
		this.keyNavigator.update(this.data, this.expanded)
	}

	@watch(function(){return this.multipleSelect ? undefined : this.selected[0]}, {immediate: true})
	protected onSingleSelectedChanged(firstSelected: T | undefined) {
		if (firstSelected === undefined) {
			return
		}

		if (this.autoExpanded === 'always') {
			this.expandDeeply(firstSelected)
		}
		else if (this.autoExpanded === 'once') {
			this.expandDeeply(firstSelected)
			this.autoExpanded = 'none'
		}
	}

	protected override render() {
		return html`
			<template class="list" role=${this.listRole}
				?:scrollTo=${this.autoScrollSelected, this.getSelectionScrollOptions(this.data)}
				aria-multiselectable=${this.selectable && this.multipleSelect && this.listRole !== 'list' ? 'true' : null}
			>
				${this.renderItems(this.data, 0)}
			</template>
		`
	}

	/** A popup level can have its own scroller outside the root list. */
	protected renderItems(
		items: ListItem<T>[],
		depth: number,
		scroller = this.partialRenderingScrollerSelector
	): TemplateResult {
		if (this.shouldRenderPartialRepeat(items)) {
			return html`
				<PartialRepeat class="list-partial-repeat"
					.data=${items}
					.renderFn=${(item: ListItem<T>) => this.renderItemOrSplitter(item, depth)}
					.overflowDirection="vertical"
					.guessedItemSize=${25}
					.scrollerSelector=${scroller}
					.measureItemSizes
				/>
			`
		}
		else {
			return html`
				<lu:for ${item} of ${items}>
					${this.renderItemOrSplitter(item, depth)}
				</lu:for>
			`
		}
	}

	protected shouldRenderPartialRepeat(items: ListItem<T>[]) {
		return this.partialRenderingScrollerSelector && items.length > 50
	}

	/** Render the same separators that keyboard navigation skips. */
	protected renderItemOrSplitter(item: ListItem<T>, depth: number): TemplateResult {
		if (ListItemNavigator.isSplitter(item)) {
			return html`<div class="list-splitter" role="separator"></div>`
		}
		else {
			return this.renderItem(item as ListItem<T>, depth)
		}
	}

	protected renderItem(item: ListItem<T>, depth: number): TemplateResult {
		let expanded = this.hasExpanded(item.value!)
		let itemTooltip = this.renderTooltip(item)
		let itemContextmenu = this.renderContextmenu(item)

		return html`
			<div class="list-item-container"
				role=${this.listRole === 'tree' ? 'treeitem' : null}
				aria-level=${this.listRole === 'tree' ? depth + 1 : null}
				aria-expanded=${this.listRole === 'tree' && item.children?.length ? String(expanded) : null}
				aria-selected=${this.listRole === 'tree' && this.selectable ? String(this.hasSelected(item.value!)) : null}
			>
				<div
					class="list-item"
					role=${this.listRole === 'tree' ? null : this.listRole === 'listbox' ? 'option' : 'listitem'}
					aria-selected=${this.listRole === 'listbox' ? String(this.hasSelected(item.value!)) : null}
					:class.selected=${this.hasSelected(item.value!)}
					:class.arrow-selected=${item === this.keyNavigator.current}
					?:tooltip=${itemTooltip, itemTooltip!, this.tooltipOptions}
					?:contextmenu=${itemContextmenu, itemContextmenu!, {matchSelector: '.list-item', activeClassName: 'popped'} as PopupOptions}
					@click.prevent=${() => this.onClickItem(item)}
				>
					${this.renderIndents(depth)}
					${this.renderItemPlaceholder(item, expanded)}
					${this.renderItemIcon(item)}
					${this.renderListRow(item)}
					${this.renderSelectedIcon(item)}
				</div>

				${this.renderSubsection(item, expanded, depth)}
			</div>
		`
	}

	protected renderIndents(depth: number) {
		let indentWidth = CSSUtils.add(CSSUtils.multiply(this.indentSize, depth)!, this.startIndentSize)

		return html`
			<div class="list-indents"
				:style.width=${indentWidth}
			></div>
		`
	}

	protected renderItemPlaceholder(item: ListItem<T>, expanded: boolean) {
		let children = item.children
		if (!children) {
			return null
		}

		if (children.length > 0) {
			return html`
				<div class="list-toggle-placeholder"
					@click.stop=${() => this.toggleExpanded(item.value!)}
				>
					${this.renderExpandIcon(expanded)}
				</div>
			`
		}
		else {
			return html`<div class="list-toggle-placeholder" />`
		}
	}

	protected renderExpandIcon(expanded: boolean) {
		return html`
			<Icon class="list-toggle-icon"
				:style.transform=${expanded ? 'rotate(90deg)': 'none'}
				.code=${IconTriangleRight}
			/>`
	}

	protected renderItemIcon(item: ListItem<T>) {
		if (item.icon === undefined) {
			return null
		}

		return html`
			<div class="list-icon">
				<lu:if ${item.icon}>
					<Icon .code=${item.icon!} />
				</>
			</div>
		`
	}

	/** Decide how to render list item tooltip, can be overwritten. */
	protected renderTooltip(item: ListItem<T>): RenderResultRenderer | undefined {
		return item.tooltip
	}

	/** Decide how to render list item tooltip, can be overwritten. */
	protected renderContextmenu(_item: ListItem<T>): RenderResultRenderer {
		return null
	}

	/** 
	 * Render item row, can be overwritten for sub classes
	 * who know about more details about data items.
	 */
	protected renderListRow(item: ListItem<T>): RenderResult {
		return html`
			<div class="list-row">
				${this.renderItemContent(item)}
			</div>
		`
	}

	/** Render content or text for select display. */
	protected renderItemContent(item: ListItem<T>): RenderResult | undefined {
		return this.contentRenderer ? this.contentRenderer(item) : item.content ?? item.text
	}

	protected renderSelectedIcon(item: ListItem<T>) {
		if (!this.hasSelected(item.value!)) {
			return null
		}

		return html`
			<Icon class="list-selected-icon" .code=${IconChecked} />
		`
	}

	protected renderSubsection(item: ListItem<T>, expanded: boolean, depth: number) {
		let children = item.children
		if (!children || children.length === 0 || !expanded) {
			return null
		}

		return html`
			<div class="list-subsection"
				role=${this.listRole === 'tree' ? 'group' : null}
				:transition=${
					() => item.value === this.latestExpandedOrCollapsed
						? fold()
						: null
				}
			>
				${this.renderItems(children!, depth + 1)}
			</div>
		`
	}

	/** Whether an item has been selected.  */
	protected hasSelected(value: T): boolean {
		return this.selected.includes(value)
	}

	/** Whether an item has been expanded.  */
	protected hasExpanded(value: T): boolean {
		return this.expanded.includes(value)
	}

	/** Toggle expanded state. */
	protected toggleExpanded(value: T) {
		if (this.hasExpanded(value)) {
			this.expanded.splice(this.expanded.indexOf(value), 1)
		}
		else {
			this.expanded.push(value)
		}

		this.latestExpandedOrCollapsed = value
	}

	/** Do selection or navigation. */
	protected onClickItem(this: List, item: ListItem<T>) {
		if (this.selectable && (this.dirSelectable || !item.children)) {
			if (this.multipleSelect) {
				if (this.selected.includes(item.value)) {
					this.selected.splice(this.selected.indexOf(item.value), 1)
				}
				else {
					this.selected.push(item.value)
				}
			}
			else {
				this.selected = [item.value]
			}

			this.fire('select', this.selected)
		}

		this.fire('click-item', item.value)
	}

	/** 
	 * If get contained in a scroller, scroll first selected item to topmost or leftmost of scroll viewport.
	 * Returns a promise which will be resolved after scrolling end,
	 * and resolve by whether scrolled.
	 */
	async scrollSelectedToStart(gap?: number, duration?: number, easing?: PerFrameTransitionEasingName): Promise<boolean> {
		if (this.multipleSelect) {
			console.warn(`'scrollSelectedToStart' can only work in single selection mode`)
			return false
		}

		if (this.selected.length !== 1) {
			return false
		}

		let el = this.el.querySelector('.list-item.selected') as HTMLElement | null
		if (!el) {
			let selected = this.selected[0]
			let itemPath = this.findItemPathsTo(selected)
			if (!itemPath) {
				return false
			}
			
			if (!await this.ensureItemPathsRendered(itemPath)) {
				return false
			}

			el = this.el.querySelector('.list-item.selected') as HTMLElement | null
		}
		
		if (el) {
			return DOMScroll.scrollToStart(el, null, gap, duration, easing)
		}
		else {
			return false
		}
	}

	/** 
	 * If get contained in a scroller, scroll to view first selected item.
	 * Returns a promise which will be resolved after scrolling end,
	 * and resolve by whether scrolled.
	 */
	async scrollSelectedToView(gap?: number | number[], duration?: number, easing?: PerFrameTransitionEasingName): Promise<boolean> {
		if (this.multipleSelect) {
			console.warn(`'scrollSelectedToView' can only work in single selection mode`)
			return false
		}

		if (this.selected.length !== 1) {
			return false
		}

		let el = this.el.querySelector('.list-item.selected') as HTMLElement | null
		if (!el) {
			let selected = this.selected[0]
			let itemPath = this.findItemPathsTo(selected)
			if (!itemPath) {
				return false
			}
			
			if (!await this.ensureItemPathsRendered(itemPath)) {
				return false
			}

			el = this.el.querySelector('.list-item.selected') as HTMLElement | null
		}

		if (el) {
			return DOMScroll.scrollToView(el, null, gap, duration, easing)
		}
		else {
			return false
		}
	}

	/** Ensure an item, and all of it's ancestors rendered. */
	async ensureItemRendered(value: T): Promise<boolean> {
		let itemPath = this.findItemPathsTo(value)
		if (!itemPath) {
			return false
		}
		
		return await this.ensureItemPathsRendered(itemPath)
	}

	/** Looking for the all the ancestral list items for specified value. */
	findItemPathsTo(value: T): ItemPath<T>[] | undefined {
		for (let {path, dir} of this.walkForItemPath()) {
			if (path.item.value === value) {
				return [...dir, path]
			}
		}

		return undefined
	}

	private async ensureItemPathsRendered(itemPaths: ItemPath<T>[]): Promise<boolean> {

		// Expand all but not last, and wait for rendered.
		if (this.expandByItemPaths(itemPaths)) {
			await UpdateQueue.untilComplete()
		}

		return this.ensureEachItemPathRendered(this.el, 0, itemPaths)
	}

	/** Render each ancestor before looking for its child list. */
	private async ensureEachItemPathRendered(el: HTMLElement, depth: number, itemPaths: ItemPath<T>[]): Promise<boolean> {
		let childItemContainer = await this.getRenderedItemAt(el, itemPaths[depth].index)

		if (depth === itemPaths.length - 1) {
			return true
		}

		let childSubsection = childItemContainer?.querySelector(':scope > .list-subsection') as HTMLElement | null | undefined
		if (!childSubsection) {
			return false
		}

		return this.ensureEachItemPathRendered(childSubsection, depth + 1, itemPaths)
	}

	/** Reveal the selected row or its ancestor without opening another level. */
	protected getSelectionScrollOptions(items: ListItem<T>[]): ScrollToOptions {
		return {
			where: 'view',
			target: el => this.getSelectionScrollTarget(el, items),
		}
	}

	/** Keep keyboard navigation in control if it started while the popup was opening. */
	private async getSelectionScrollTarget(el: HTMLElement, items: ListItem<T>[]) {
		if (!this.selected.length || this.hasNavigationFocus(el)) {
			return null
		}

		let container = el === this.el
			? el
			: el.querySelector('.list-partial-repeat, .list-item')?.parentElement

		if (!container) {
			return null
		}

		// Mounting a short inline list must not move the page.
		let wrapper = ScrollUtils.findClosestSizedScrollWrapper(container)?.wrapper
		if (wrapper && wrapper === document.scrollingElement) {
			return null
		}

		for (let {path, dir} of this.walkItemsForItemPath(items, [])) {
			if (!ListItemNavigator.isSplitter(path.item) && this.hasSelected(path.item.value!)) {
				let row = await this.getRenderedItemAt(container, (dir[0] ?? path).index, true)
				if (this.hasNavigationFocus(el)) {
					return null
				}

				return row?.querySelector<HTMLElement>(':scope > .list-item') ?? row
			}
		}

		return null
	}

	/** Navigation can be controlled by a focused row or an external input. */
	private hasNavigationFocus(el: HTMLElement): boolean {
		let active = document.activeElement
		return !!this.keyboardItem || !!active && active !== el && el.contains(active)
	}

	/** Resolve an index in either a regular list or a partial repeat. */
	private async getRenderedItemAt(el: HTMLElement, index: number, opening = false): Promise<HTMLElement | null> {
		let repeat = el.querySelector(':scope > .list-partial-repeat')
		if (repeat) {
			let partialRepeat = PartialRepeat.from(repeat)

			// A new popup should not preserve the range from its previous use.
			await partialRepeat?.toRenderItemAtIndex(index, 'start', !opening)
			return partialRepeat?.getElementAtIndex(index) ?? null
		}
		else {
			return el.children.item(index) as HTMLElement | null
		}
	}

	/** Walk for item and path. */
	protected *walkForItemPath(): Iterable<{path: ItemPath<T>, dir: ItemPath<T>[]}> {
		return yield* this.walkItemsForItemPath(this.data, [])
	}

	/** Walk for item and path. */
	protected *walkItemsForItemPath(items: ListItem<T>[], paths: ItemPath<T>[]): Iterable<{path: ItemPath<T>, dir: ItemPath<T>[]}> {
		for (let index = 0; index < items.length; index++) {
			let item = items[index]

			let path: ItemPath<T> = {
				item,
				index,
			}

			yield {path, dir: paths}

			if (item.children) {
				let childPaths = [...paths, path]
				yield* this.walkItemsForItemPath(item.children, childPaths)
			}
		}
	}

	/** 
	 * Expand item, and all of it's ancestors recursively.
	 * This method will not visit dom properties, so no need update complete.
	 * Note this method will walk all data items recursively.
	 * Returns whether expanded state changed.
	 */
	expandDeeply(value: T): boolean {
		let itemPaths = this.findItemPathsTo(value)
		if (!itemPaths) {
			return false
		}

		return this.expandByItemPaths(itemPaths)
	}

	/** Returns whether expanded state changed. */
	protected expandByItemPaths(itemPaths: ItemPath<T>[]): boolean {
		let expandedChanged = false

		for (let index = 0; index < itemPaths.length - 1; index++) {
			let item = itemPaths[index].item
			if (!this.hasExpanded(item.value!)) {
				this.expanded.push(item.value!)
				expandedChanged = true
			}
		}

		return expandedChanged
	}

	/** External input currently forwarding navigation to this list. */
	protected lastKeyComeFrom: HTMLElement | null = null

	/** Restore the listener even when a cached list returns with the same input. */
	protected override onConnected() {
		super.onConnected()
		this.onKeyComeFromChange()
	}

	/** The input may stay connected after a popup list closes. */
	protected override onWillDisconnect() {
		this.setKeySource(null)
		super.onWillDisconnect()
	}

	/** Follow changes to the external input while the list is open. */
	@effect
	protected onKeyComeFromChange() {
		let comeFrom = typeof this.keyComeFrom === 'function'
			? this.keyComeFrom()
			: this.keyComeFrom

		this.setKeySource(comeFrom)
	}

	/** Transfer both input listeners together. */
	private setKeySource(comeFrom: HTMLElement | null) {
		if (comeFrom === this.lastKeyComeFrom) {
			return
		}

		if (this.lastKeyComeFrom) {
			DOMEvents.off(this.lastKeyComeFrom, 'keydown', this.keyNavigateByEvent, this)
			DOMEvents.off(this.lastKeyComeFrom, 'blur', this.onKeyComeFromBlur, this)
			this.onKeyComeFromBlur()
		}

		if (comeFrom) {

			// Consume navigation at the input before document shortcuts run.
			DOMEvents.on(comeFrom, 'keydown', this.keyNavigateByEvent, this, {delegate: false})
			DOMEvents.on(comeFrom, 'blur', this.onKeyComeFromBlur, this)
		}

		this.lastKeyComeFrom = comeFrom
	}

	/** Follow direct row focus, including Tab and pointer navigation. */
	protected syncFocusedItem(item: ListItem<T>) {
		if (this.keyNavigator.current === item) {
			return
		}

		for (let {path, dir} of this.walkForItemPath()) {
			if (path.item === item) {
				this.keyNavigator.setPath([...dir, path])
				return
			}
		}
	}

	/** Share key handling between an external input, a focused row and an open submenu. */
	protected keyNavigateByEvent(e: KeyboardEvent, item?: ListItem<T>, trigger?: HTMLElement) {
		let row = item ? trigger ?? e.target as HTMLElement : null

		// Nested controls inside a trigger own their keyboard events.
		if (!row && e.target !== this.lastKeyComeFrom) {
			return
		}

		// Keep input keystrokes local even while the user is editing text.
		if (!row) {
			e.stopPropagation()
		}

		if (!this.canNavigateByEvent(e)) {
			return
		}

		// Only take focus from the page when an open submenu receives a navigation key.
		trigger?.focus({preventScroll: true})

		let key = e.key || EventKeys.getShortcutKey(e)
		if (item) {
			this.syncFocusedItem(item)
		}
		else if (!this.inKeyNavigating && (key === 'ArrowUp' || key === 'ArrowDown')) {
			this.startKeyNavigation()
		}
		else if (!this.inKeyNavigating && key !== 'Escape' && key !== 'Cancel') {
			return
		}

		if (this.handleNavigationKey(key, row, e.repeat)) {
			e.preventDefault()

			if (row) {
				e.stopPropagation()
			}
		}
	}

	/** Leave modified shortcuts, composition and handled keys to their owners. */
	protected canNavigateByEvent(e: KeyboardEvent): boolean {
		return !e.defaultPrevented && !e.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
	}

	/** Seed the starting position once so subsequent arrows follow the highlight. */
	private startKeyNavigation() {
		this.inKeyNavigating = true
		if (!this.navigateFromSelected || !this.selected.length) {
			return
		}

		let index = this.data.findIndex(item => this.hasSelected(item.value!) && !ListItemNavigator.isSplitter(item))
		if (index >= 0) {
			this.keyNavigator.setPath([{item: this.data[index], index}])
		}
	}

	/** Return whether the list consumed the key. */
	protected handleNavigationKey(key: string, row: HTMLElement | null, repeat: boolean): boolean {
		switch (key) {
			case 'ArrowUp':
			case 'ArrowDown':
			case 'Home':
			case 'End': {
				let next = this.keyNavigator.moveSibling(key)
				if (next && row) {
					this.focusSibling(row, next)
				}
				else if (next) {
					this.scrollKeyboardItemToView()
				}
				break
			}

			case 'ArrowRight':
				this.enterBranch(row)
				break

			case 'ArrowLeft':
				this.leaveBranch(row)
				break

			case 'Enter': {
				let current = this.keyNavigator.current
				if (current && !repeat) {
					this.activateItem(current, row)
				}
				break
			}

			case 'Escape':
			case 'Cancel':
				return this.cancelNavigation(row)

			default:
				return false
		}

		return true
	}

	/** Keep the highlight visible while focus stays on the external control. */
	private async scrollKeyboardItemToView() {
		await UpdateQueue.untilComplete()
		let row = this.el.querySelector<HTMLElement>('.list-item.arrow-selected')
		if (row && this.connected) {
			await DOMScroll.scrollToView(row)
		}
	}

	/** Move focus within the current level. */
	protected focusSibling(row: HTMLElement, next: ItemPath<T>) {
		return this.focusItemAt(row.parentElement!, row, next)
	}

	/** Render the destination if necessary before moving focus to it. */
	protected async focusItemAt(container: HTMLElement, previousFocus: Element | null, next: ItemPath<T>) {
		let repeat = container.classList.contains('list-partial-repeat')
			? PartialRepeat.from(container)
			: null

		if (repeat && !repeat.isIndexRendered(next.index)) {
			await repeat.toRenderItemAtIndex(next.index, 'start')

			if (this.keyNavigator.current !== next.item
				|| document.activeElement !== previousFocus && document.activeElement !== document.body
			) {
				return
			}
		}

		let target = repeat
			? repeat.getElementAtIndex(next.index)
			: container.children[next.index] as HTMLElement

		target?.focus()
	}

	/** Expand an inline branch before navigating to its first child. */
	protected enterBranch(_row: HTMLElement | null) {
		let item = this.keyNavigator.current
		if (item?.children?.length && !this.hasExpanded(item.value!)) {
			this.toggleExpanded(item.value!)
		}

		this.keyNavigator.moveRight()
	}

	/** Move back to the parent in an inline tree. */
	protected leaveBranch(_row: HTMLElement | null) {
		this.keyNavigator.moveLeft()
	}

	/** Preserve native click listeners on focused rows and input focus for search lists. */
	protected activateItem(item: ListItem<T>, row: HTMLElement | null) {
		if (row) {
			row.click()
		}
		else {
			this.onClickItem(item)
		}
	}

	/** Clear the keyboard highlight and allow text editing again. */
	protected cancelNavigation(_row: HTMLElement | null): boolean {
		this.inKeyNavigating = false
		this.keyNavigator.clear()
		return true
	}

	/** Stop navigating when the external input loses focus. */
	protected onKeyComeFromBlur() {
		this.cancelNavigation(null)
	}
}
