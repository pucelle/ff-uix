import {Observed} from 'lupos'
import type {ItemPath, ListItem} from '../list'


/** Keys that navigate within the current level. */
type SiblingKey = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'


/** Track the active item and its ancestors independently of how the list renders them. */
export class ListItemNavigator<T = any> implements Observed {

	/** Separators occupy a data index but cannot receive focus. */
	static isSplitter(item: ListItem): boolean {
		return item.value === undefined && !item.text && !item.content
	}

	/** Items at the root level. */
	private data: readonly ListItem<T>[] = []

	/** Expanded branches, shared with the list. */
	private expanded: readonly T[] = []

	/** Root through current item, with indices relative to each level. */
	private path: ItemPath<T>[] = []

	/** Follow replacement data and expansion arrays. */
	update(data: readonly ListItem<T>[], expanded: readonly T[]) {
		this.data = data
		this.expanded = expanded
		this.correctPath()
	}

	/** Synchronize with focus entering a row through Tab or a pointer. */
	setPath(path: ItemPath<T>[]) {
		this.path = path
	}

	/** Active item for highlighting and activation. */
	get current(): ListItem<T> | undefined {
		return this.position?.item
	}

	/** Current item and its index within the active level. */
	get position(): ItemPath<T> | undefined {
		this.correctPath()
		return this.path[this.path.length - 1]
	}

	/** Revalidate indices and discard descendants of removed or collapsed branches. */
	private correctPath() {
		let items = this.data

		for (let i = 0; i < this.path.length; i++) {
			let entry = this.path[i]
			let item = entry.item
			if (items[entry.index] !== item) {
				entry.index = items.indexOf(item)
			}

			if (entry.index < 0 || ListItemNavigator.isSplitter(item)) {
				this.path = this.path.slice(0, i)
				break
			}

			if (i + 1 < this.path.length) {
				if (!item.children || !this.expanded.includes(item.value!)) {
					this.path = this.path.slice(0, i + 1)
					break
				}

				items = item.children
			}
		}
	}

	/** Move within one level, wrapping past either end and skipping separators. */
	moveSibling(key: SiblingKey): ItemPath<T> | undefined {
		let current = this.position
		let items = this.path.at(-2)?.item.children ?? this.data
		let step = key === 'ArrowUp' || key === 'End' ? -1 : 1
		let start = key === 'Home' || key === 'End' ? undefined : current?.index
		let next = this.findNext(items, step, start)

		if (!next || next.index === current?.index) {
			return undefined
		}

		this.path = [...this.path.slice(0, -1), next]
		return next
	}

	/** Enter a branch from either end, skipping separators. */
	moveRight(edge: 'first' | 'last' = 'first'): ItemPath<T> | undefined {
		let children = this.current?.children
		let next = children && this.findNext(children, edge === 'first' ? 1 : -1)
		if (next) {
			this.path = [...this.path, next]
		}

		return next
	}

	/** Return to the parent without moving above the root level. */
	moveLeft(): ItemPath<T> | undefined {
		if (!this.position || this.path.length < 2) {
			return undefined
		}

		this.path = this.path.slice(0, -1)
		return this.path.at(-1)
	}

	/** Search at most once around the level, including empty and separator-only lists. */
	private findNext(items: readonly ListItem<T>[], step: number, start?: number): ItemPath<T> | undefined {
		let index = start ?? (step > 0 ? -1 : 0)

		for (let remaining = items.length; remaining > 0; remaining--) {
			index = (index + step + items.length) % items.length
			let item = items[index]
			if (!ListItemNavigator.isSplitter(item)) {
				return {item, index}
			}
		}

		return undefined
	}

	/** End keyboard navigation. */
	clear() {
		this.path = []
	}
}
