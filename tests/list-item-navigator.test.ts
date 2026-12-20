import {describe, expect, it} from 'vitest'
import {ListItemNavigator} from '../src/components/list-helpers/list-item-navigator'


describe('ListItemNavigator', () => {
	it('skips separators and wraps within the current level', () => {
		let first = {value: 'first'}
		let last = {value: 'last'}
		let parent = {value: 'parent', children: [{}, first, {}, last, {}]}
		let navigator = new ListItemNavigator<string>()
		navigator.update([{}, parent, {}], ['parent'])

		expect(navigator.moveSibling('ArrowUp')).toEqual({item: parent, index: 1})
		expect(navigator.moveRight()).toEqual({item: first, index: 1})
		expect(navigator.moveSibling('ArrowUp')).toEqual({item: last, index: 3})
		expect(navigator.moveSibling('ArrowDown')?.item).toBe(first)
		expect(navigator.moveSibling('End')?.item).toBe(last)
		expect(navigator.moveSibling('Home')?.item).toBe(first)
		expect(navigator.moveLeft()?.item).toBe(parent)
		expect(navigator.moveRight('last')).toEqual({item: last, index: 3})
		expect(navigator.moveLeft()?.item).toBe(parent)
		expect(navigator.moveLeft()).toBeUndefined()
		expect(navigator.current).toBe(parent)
	})

	it('repairs the index after a reorder and discards hidden or removed branches', () => {
		let child = {value: 'child'}
		let parent = {value: 'parent', children: [child]}
		let first = {value: 'first'}
		let last = {value: 'last'}
		let items = [parent, last]
		let expanded = ['parent']
		let navigator = new ListItemNavigator<string>()
		navigator.update(items, expanded)
		navigator.moveSibling('ArrowDown')
		navigator.moveRight()

		items.unshift(first)
		expanded.pop()
		expect(navigator.position).toEqual({item: parent, index: 1})
		expect(navigator.moveSibling('ArrowDown')?.item).toBe(last)
		items.pop()
		expect(navigator.current).toBeUndefined()
	})

	it('does not create a position for empty lists or separator-only levels', () => {
		let navigator = new ListItemNavigator<string>()
		expect(navigator.moveSibling('ArrowDown')).toBeUndefined()
		navigator.update([{}, {}], [])
		expect(navigator.moveSibling('Home')).toBeUndefined()
		expect(navigator.current).toBeUndefined()

		let parent = {value: 'parent', children: [{}]}
		navigator.update([parent], ['parent'])
		navigator.moveSibling('End')
		expect(navigator.moveRight()).toBeUndefined()
		expect(navigator.current).toBe(parent)
	})
})
