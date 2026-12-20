import {css, html, fade} from 'lupos.html'
import {ItemPath, List, ListItem} from './list'
import {popup, PopupOptions} from '../bindings/popup'
import {Popup} from './popup'
import {Icon} from './icon'
import {IconRight} from '../icons'
import {tooltip} from '../bindings/tooltip'
import {contextmenu} from '../bindings/contextmenu'


/** Submenu bindings follow their trigger elements, including rows rendered in a popup. */
const SUBMENUS = new WeakMap<HTMLElement, submenu>()


/** `<DropList>` renders sub list as popup content. */
export class DropList<T> extends List<T> {

	static override style = css`
		.drop-list{
			border-bottom: none;
			padding: 0.5em 0;
			overflow-y: auto;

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

	protected override render() {
		return html`
			<template class="list drop-list" role="menu">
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
						onOpenedChange: (opened: boolean) => {
							this.onPopupOpenedChange(item, opened)
							this.popupOptions.onOpenedChange?.(opened)
						},
					} as Partial<PopupOptions>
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
				:transition=${fade()}
				.triangle=${false}
			>
				${this.renderItems(children, depth + 1)}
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

	/** Enter leaves focus on the parent until an arrow chooses a submenu item. */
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
		return super.doHide(immediately)
	}
}
