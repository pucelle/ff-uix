import {css, html, fade} from 'lupos.html'
import {DOMEvents} from 'lupos'
import {PopupStacker} from 'ff-kit'
import {ItemPath, List, ListItem} from './list'
import {popup, PopupOptions} from '../bindings/popup'
import {Popup} from './popup'
import {Icon} from './icon'
import {IconRight} from '../icons'
import {tooltip} from '../bindings/tooltip'
import {contextmenu} from '../bindings/contextmenu'
import {scrollTo} from '../bindings/scroll-to'


/** Submenu bindings follow their trigger elements, including rows rendered in a popup. */
const SUBMENUS = new WeakMap<HTMLElement, submenu>()

/** Only the most recently opened level should receive unclaimed keys. */
const OPEN_MENUS: {el: HTMLElement, onKeyDown: (e: KeyboardEvent) => void}[] = []


/** Forward keyboard entry to the same item handler as a focused trigger. */
interface SubmenuOptions extends PopupOptions {

	/** Handle an arrow or dismissal key when the trigger does not have focus. */
	onNavigate: (e: KeyboardEvent, row: HTMLElement) => void
}


/** `<DropList>` renders sub list as popup content. */
export class DropList<T> extends List<T> {

	static override style = css`
		.drop-list{
			border-bottom: none;
			padding: 0.5em 0;

			.list-item{
				padding-inline: 0.8em;
			}
		}

		.drop-list-subsection{
			padding: 0.5em 0;
			border-radius: var(--border-radius);

			.list-item{
				padding-inline: 0.8em;
			}
		}
		
		.drop-list-selected-icon{
			display: flex;
			margin: auto 0 auto 0.4em;
		}
	`


	/** Additional class name which will apply to popup subsection. */
	subsectionClassName: string = ''

	/** Tooltip options for list item popped-up drop. */
	popupOptions: Partial<PopupOptions> = {}

	/** Reveal the current selection at each level as it opens. */
	override autoScrollSelected = true

	/** A popup list can accept keys before any of its rows has focus. */
	protected override onConnected() {
		super.onConnected()

		let host = Popup.fromClosest(this.el)
		if (host) {
			registerMenu(this.el, e => this.onRootKeyDown(e, host))
		}
	}

	/** Release keyboard entry when a popup closes, including cached popups. */
	protected override onWillDisconnect() {
		unregisterMenu(this.el)
		super.onWillDisconnect()
	}

	/** Start at the appropriate edge each time focus enters from outside the list. */
	private onRootKeyDown(e: KeyboardEvent, host: Popup) {
		let trigger = host.getTriggerElement()
		if (!trigger || this.lastKeyComeFrom || !this.canNavigateByEvent(e)) {
			return
		}

		if (e.target !== trigger && e.target !== this.el && !isMenuBackground(e.target, host)) {
			return
		}

		let key = e.key
		if (key === 'Escape' || key === 'Cancel') {
			this.cancelNavigation(this.el)
		}
		else if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
			this.keyNavigator.clear()
			let next = this.keyNavigator.moveSibling(key)
			if (!next) {
				return
			}

			let container = this.el.querySelector<HTMLElement>(':scope > .list-partial-repeat') ?? this.el
			this.focusItemAt(container, document.activeElement, next)
		}
		else {
			return
		}

		e.preventDefault()
		e.stopPropagation()
	}

	protected override render() {
		return html`
			<template class="list drop-list" role="menu"
				?:scrollTo=${this.autoScrollSelected, this.getSelectionScrollOptions(this.data)}
			>
				${this.renderItems(this.data, 0)}
			</template>
		`
	}

	protected override renderItem(item: ListItem<T>, depth: number) {
		let children = item.children
		let itemTooltip = this.renderTooltip(item)
		let itemContextmenu = this.renderContextmenu(item)

		return html`
			<div
				class="list-item"
				tabindex="0"
				role=${this.selectable ? 'menuitemcheckbox' : 'menuitem'}
				aria-checked=${this.selectable ? String(this.hasSelected(item.value!)) : null}
				aria-haspopup=${children?.length ? 'menu' : null}
				:class.selected=${this.hasSelected(item.value!)}
				:class.arrow-selected=${this.inKeyNavigating && item === this.keyNavigator.current}
				?:tooltip=${itemTooltip, itemTooltip!}
				?:contextmenu=${itemContextmenu, itemContextmenu!}
				?:submenu=${children && children.length > 0,
					() => this.renderItemPopupContent(item, depth),
					{
						key: 'drop-list',
						position: 'r',
						reTarget: '.list-item',
						activeClassName: 'popped',
						gaps: -1,
						...this.popupOptions,
						ariaExpanded: true,
						onNavigate: (e, row) => this.keyNavigateByEvent(e, item, row),
						onOpenedChange: (opened: boolean) => {
							this.onPopupOpenedChange(item, opened)
							this.popupOptions.onOpenedChange?.(opened)
						},
					} as Partial<SubmenuOptions>
				}
				@focus.self=${() => this.syncFocusedItem(item)}
				@keydown.native.self=${(e: KeyboardEvent) => this.keyNavigateByEvent(e, item)}
				@click.prevent=${() => this.onClickItem(item)}
			>
				${this.renderItemIcon(item)}
				${this.renderListRow(item)}
				${this.renderSelectedIcon(item)}
				${this.renderDropListSelectedIcon(item)}
			</div>
		`
	}

	protected renderItemPopupContent(item: ListItem<T>, depth: number) {
		let children = item.children
		if (!children || children.length === 0) {
			return null
		}

		return html`
			<Popup class="drop-list-subsection ${this.subsectionClassName}"
				role="menu"
				?:scrollTo=${this.autoScrollSelected, this.getSelectionScrollOptions(children)}
				:transition=${fade()}
				.triangle=${false}
			>
				${this.renderItems(children, depth + 1, '.popup-inner')}
			</Popup>
		`
	}

	protected renderDropListSelectedIcon(item: ListItem<T>) {
		let children = item.children
		if (!children || children.length === 0) {
			return null
		}

		return html`
			<Icon class="drop-list-selected-icon"
				.code=${IconRight}
				.width=${17}
				.height=${21}
			/>
		`
	}

	/** Enter an open submenu from either edge regardless of how it opened. */
	protected override handleNavigationKey(key: string, row: HTMLElement | null, repeat: boolean): boolean {
		if (row && (key === 'ArrowDown' || key === 'ArrowUp') && SUBMENUS.get(row)?.opened) {
			this.enterBranch(row, key === 'ArrowUp' ? 'last' : 'first')
			return true
		}

		return super.handleNavigationKey(key, row, repeat)
	}

	/** Close the previous sibling's submenu before moving focus. */
	protected override focusSibling(row: HTMLElement, next: ItemPath<T>) {
		SUBMENUS.get(row)?.hidePopup()
		return super.focusSibling(row, next)
	}

	/** Open the submenu and move focus once the popup is ready. */
	protected override enterBranch(row: HTMLElement | null, edge: 'first' | 'last' = 'first') {
		if (!row) {
			super.enterBranch(row)
			return
		}

		let child = SUBMENUS.get(row)
		if (child) {
			child.showPopup()

			let next = this.keyNavigator.moveRight(edge)
			if (next) {
				child.enter(container => this.focusItemAt(container, row, next))
			}
		}
	}

	/** Close the current branch or return to its parent trigger. */
	protected override leaveBranch(row: HTMLElement | null) {
		let child = row && SUBMENUS.get(row)
		if (child?.opened) {
			child.hidePopup()
		}
		else if (this.keyNavigator.moveLeft() && row) {
			let parent = Popup.fromClosest(row)
			let trigger = parent?.getTriggerElement()
			
			parent?.close()
			trigger?.focus()
		}
	}

	/** Enter toggles a parent in place and activates a leaf normally. */
	protected override activateItem(item: ListItem<T>, row: HTMLElement | null) {
		let child = row && SUBMENUS.get(row)
		if (child) {
			child.toggle()
		}
		else {
			super.activateItem(item, row)
		}
	}

	/** Close the entire popup chain, keeping an inline list in place. */
	protected override cancelNavigation(row: HTMLElement | null): boolean {
		super.cancelNavigation(row)
		if (!row) {
			return true
		}

		let host = Popup.fromClosest(this.el)
		let trigger = host?.getTriggerElement()
		let expanded = this.el.querySelectorAll<HTMLElement>('.list-item[aria-expanded="true"]')
		let restore = this.el.contains(row) ? row : null
		let closed = false

		for (let item of expanded) {
			if (item.closest('.drop-list') === this.el) {
				restore ??= item
				SUBMENUS.get(item)?.hidePopup()
				closed = true
			}
		}

		if (host && trigger) {
			host.close()
			trigger.focus()
			return true
		}

		restore?.focus()
		return closed
	}

	/** Keep the list's expansion state in sync with the popup. */
	protected onPopupOpenedChange(item: ListItem<T>, opened: boolean) {
		if (this.hasExpanded(item.value!) !== opened) {
			this.toggleExpanded(item.value!)
		}
	}
}


/** A submenu can open in place or move focus into the newly rendered content. */
class submenu extends popup {

	/** Navigation belongs to the list that rendered this trigger. */
	protected declare options: SubmenuOptions

	/** An arrow key may arrive before the popup has finished rendering. */
	private pendingFocus: ((container: HTMLElement) => void) | null = null

	/** Associate keyboard actions with this row's existing popup. */
	override afterConnectCallback() {
		SUBMENUS.set(this.el, this)
		return super.afterConnectCallback()
	}

	/** A reused row may become a leaf. */
	override beforeDisconnectCallback() {
		SUBMENUS.delete(this.el)
		super.beforeDisconnectCallback()
	}

	/** Enter toggles the popup while keeping focus on the parent. */
	toggle() {
		this.onToggleShowHide()
	}

	/** Listen only while a submenu is open, without moving focus on hover. */
	protected override doShow() {
		registerMenu(this.el, e => this.onSubmenuKeyDown(e))
		return super.doShow()
	}

	/** Let focused controls and rows inside the active menu handle their own keys. */
	private onSubmenuKeyDown(e: KeyboardEvent) {
		switch (e.key) {
			case 'ArrowDown':
			case 'ArrowUp':
			case 'ArrowRight':
			case 'ArrowLeft':
			case 'Escape':
			case 'Cancel':
				if (this.canEnterFrom(e.target)) {
					this.options.onNavigate(e, this.el)
				}
				break
		}
	}

	/** Hover can leave focus on a sibling or an ancestor in the same menu chain. */
	private canEnterFrom(target: EventTarget | null): boolean {
		if (target === this.el) {
			return false
		}

		if (isMenuBackground(target, this.popup)) {
			return true
		}

		if (!(target instanceof Element)) {
			return false
		}

		if (target.matches('.list-item') && target.parentElement) {
			return PopupStacker.hasContainedOrPopped(target.parentElement, this.el)
		}

		// Clicking the root trigger can leave it focused while hover opens deeper levels.
		return (!target.contains(this.el) || target.matches('.popup'))
			&& PopupStacker.hasContainedOrPopped(target, this.el)
	}

	/** Enter an open submenu or wait for its pending render. */
	enter(focus: (container: HTMLElement) => void) {
		this.pendingFocus = focus
		if (this.popup?.getTriggerElement() === this.el) {
			this.mayGetFocus()
		}
	}

	/** Move focus only if the user is still on the trigger after rendering. */
	protected override mayGetFocus() {
		let focus = this.pendingFocus
		if (focus) {
			this.pendingFocus = null

			if (document.activeElement === this.el) {
				let el = this.popup!.el
				let container = el.querySelector<HTMLElement>('.list-partial-repeat')
					?? el.querySelector('.list-item')?.parentElement

				if (container) {
					focus(container)
				}
			}
		}
		else {
			super.mayGetFocus()
		}
	}

	/** Cancel any focus request if the popup closes before rendering. */
	protected override doHide(immediately: boolean) {
		this.pendingFocus = null
		unregisterMenu(this.el)
		
		return super.doHide(immediately)
	}
}


/** Share a single document listener across root popups and their submenus. */
function registerMenu(el: HTMLElement, onKeyDown: (e: KeyboardEvent) => void) {
	if (!OPEN_MENUS.length) {
		DOMEvents.on(document, 'keydown', onDocumentKeyDown, null, {capture: true})
	}

	OPEN_MENUS.push({el, onKeyDown})
}


/** Keep text entry and other controls independent of menu navigation. */
function onDocumentKeyDown(e: KeyboardEvent) {
	let target = e.target
	if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) {
		return
	}

	OPEN_MENUS.at(-1)?.onKeyDown(e)
}


/** Hover can leave focus on the page, while a click may focus the popup itself. */
function isMenuBackground(target: EventTarget | null, host: Popup | null): boolean {
	return target === document || target === document.body || target === document.documentElement || target === host?.el
}


/** Restore the previous level or stop listening when the last popup closes. */
function unregisterMenu(el: HTMLElement) {
	let index = OPEN_MENUS.findIndex(menu => menu.el === el)
	if (index < 0) {
		return
	}

	OPEN_MENUS.splice(index, 1)

	if (!OPEN_MENUS.length) {
		DOMEvents.off(document, 'keydown', onDocumentKeyDown, null, true)
	}
}
