import {afterEach, test} from 'node:test'
import assert from 'node:assert/strict'
import {Event as DOMEvent} from 'linkedom'
import {SSR} from 'lupos.html/ssr'
import {CompiledTemplateResult, TextTemplateMaker} from 'lupos.html'
import {DOMEvents, UpdateQueue, trackGet, trackSet} from 'lupos'
import {translations} from 'ff-kit'
import {Checkbox} from '../out/components/checkbox.js'
import {Radio} from '../out/components/radio.js'
import {Switch} from '../out/components/switch.js'
import {Slider} from '../out/components/slider.js'
import {Progress} from '../out/components/progress.js'
import {Input} from '../out/components/input.js'
import {Textarea} from '../out/components/textarea.js'
import {Search} from '../out/components/search.js'
import {Select} from '../out/components/select.js'
import {List} from '../out/components/list.js'
import {DropList} from '../out/components/drop-list.js'
import {PartialRepeat} from '../out/components/partial-repeat.js'
import {LiveRepeat} from '../out/components/live-repeat.js'
import {AsyncLiveRepeat} from '../out/components/live-repeat-async.js'
import {PageDataLoader} from '../out/data/page-data-loader.js'
import {Store} from '../out/data/store.js'
import {Popup} from '../out/components/popup.js'
import {Modal} from '../out/components/modal.js'
import {Dialog} from '../out/components/dialog.js'
import {Loader} from '../out/components/loader.js'
import {popup} from '../out/bindings/popup.js'
import {scrollTo} from '../out/bindings/scroll-to.js'
import {tooltip} from '../out/bindings/tooltip.js'
import {Dropdown} from '../out/components/dropdown.js'
import {Table} from '../out/components/table.js'


let components = []


/** Connect compiled templates in the framework's existing SSR DOM. */
async function mount(Com, properties = {}, attached = false) {
	new SSR('/')
	let component = new Com(document.createElement('div'))
	Object.assign(component, properties)
	components.push(component)
	if (attached) {
		document.body.append(component.el)
	}
	await component.connectManually()
	await UpdateQueue.untilComplete()
	return component
}


/** Notify the observer after writes from an untransformed JavaScript test. */
async function change(component, properties) {
	Object.assign(component, properties)
	trackSet(component, ...Object.keys(properties))
	await UpdateQueue.untilComplete()
}


afterEach(async () => {
	for (let component of components) {
		await component.remove()
	}

	components = []
})

test('checkbox exposes false, checked, and mixed states after updates', async () => {
	let checkbox = await mount(Checkbox)
	assert.equal(checkbox.el.getAttribute('aria-checked'), 'false')
	await change(checkbox, {checked: true})
	assert.equal(checkbox.el.getAttribute('aria-checked'), 'true')
	await change(checkbox, {indeterminate: true})
	assert.equal(checkbox.el.getAttribute('aria-checked'), 'mixed')
})

test('radio and switch expose false states as attribute values', async () => {
	let radio = await mount(Radio)
	assert.equal(radio.el.getAttribute('aria-checked'), 'false')
	let toggle = await mount(Switch, {value: true})
	assert.equal(toggle.el.getAttribute('aria-checked'), 'true')
})

test('slider exposes bounds, value, and updated orientation', async () => {
	let slider = await mount(Slider, {min: 10, max: 30, value: 20})
	assert.equal(slider.el.getAttribute('aria-valuemin'), '10')
	assert.equal(slider.el.getAttribute('aria-valuemax'), '30')
	assert.equal(slider.el.getAttribute('aria-valuenow'), '20')
	assert.equal(slider.el.hasAttribute('aria-orientation'), false)
	await change(slider, {vertical: true, value: 30})
	assert.equal(slider.el.getAttribute('aria-orientation'), 'vertical')
	assert.equal(slider.el.getAttribute('aria-valuenow'), '30')
})

test('progress exposes percentage and clamps its accessible value', async () => {
	let progress = await mount(Progress, {value: 0.25})
	assert.equal(progress.el.getAttribute('role'), 'progressbar')
	assert.equal(progress.el.hasAttribute('aria-valuemin'), false)
	assert.equal(progress.el.hasAttribute('aria-valuemax'), false)
	assert.equal(progress.el.getAttribute('aria-valuenow'), '25')
	await change(progress, {value: 2})
	assert.equal(progress.el.getAttribute('aria-valuenow'), '100')
})

test('native inputs and textareas link validation messages and clear them after reset', async () => {
	for (let Com of [Input, Textarea, Search]) {
		let input = await mount(Com, {
			ariaLabel: 'Name',
			touched: true,
			valid: false,
			errorMessage: 'Required',
		})

		let field = input.el.querySelector('.input-field')
		assert.equal(input.el.hasAttribute('role'), false)
		assert.equal(field.getAttribute('aria-label'), 'Name')
		assert.equal(field.getAttribute('aria-invalid'), 'true')
		assert.equal(field.hasAttribute('aria-errormessage'), false)
		let errorId = field.getAttribute('aria-describedby')
		assert.equal(input.el.querySelector('#' + errorId).textContent, 'Required')
		await change(input, {touched: false})
		assert.equal(field.hasAttribute('aria-invalid'), false)
		assert.equal(field.hasAttribute('aria-describedby'), false)
	}
})

test('tooltip validation keeps a message available for the native field', async () => {
	let input = await mount(Input, {
		touched: true,
		valid: false,
		errorMessage: 'Required',
		errorOnTooltip: true,
	})
	let field = input.el.querySelector('input')
	let error = input.el.querySelector('#' + field.getAttribute('aria-describedby'))
	assert.equal(field.hasAttribute('aria-errormessage'), false)
	assert.equal(error.textContent, 'Required')
	assert.equal(error.hasAttribute('hidden'), true)
})

test('search semantics belong to the native field', async () => {
	let search = await mount(Search, {ariaLabel: 'Search products'})
	assert.equal(search.el.hasAttribute('role'), false)
	assert.equal(search.el.querySelector('input').getAttribute('role'), 'searchbox')
	assert.equal(search.el.querySelector('input').getAttribute('aria-label'), 'Search products')
})

test('select exposes the expansion state on its active combobox', async () => {
	let select = await mount(Select, {ariaLabel: 'Country'})
	assert.equal(select.el.getAttribute('role'), 'combobox')
	assert.equal(select.el.getAttribute('aria-expanded'), 'false')
	assert.equal(select.el.hasAttribute('aria-haspopup'), false)
	assert.equal(select.el.hasAttribute('aria-controls'), false)
	await change(select, {editing: true})
	let field = select.el.querySelector('input')
	assert.equal(field.getAttribute('role'), 'combobox')
	assert.equal(field.hasAttribute('aria-haspopup'), false)
	assert.equal(field.getAttribute('aria-autocomplete'), 'list')
	assert.equal(select.el.hasAttribute('aria-expanded'), false)
	assert.equal(field.getAttribute('aria-expanded'), 'false')
	await change(select, {editing: false})
	assert.equal(select.el.getAttribute('aria-expanded'), 'false')
})

test('selectable lists expose options and selection updates', async () => {
	let list = await mount(List, {
		selectable: true,
		multipleSelect: true,
		data: [{value: 'a', text: 'A'}, {value: 'b', text: 'B'}],
		selected: ['a'],
	})

	assert.equal(list.el.getAttribute('role'), 'listbox')
	assert.equal(list.el.getAttribute('aria-multiselectable'), 'true')
	let options = list.el.querySelectorAll('[role="option"]')
	assert.equal(options.length, 2)
	assert.equal(options[0].getAttribute('aria-selected'), 'true')
	assert.equal(options[1].getAttribute('aria-selected'), 'false')
	await change(list, {selected: ['b']})
	assert.equal(options[0].getAttribute('aria-selected'), 'false')
	assert.equal(options[1].getAttribute('aria-selected'), 'true')
})

test('single-selection lists omit the default multiselectable state', async () => {
	let list = await mount(List, {selectable: true})
	assert.equal(list.el.getAttribute('role'), 'listbox')
	assert.equal(list.el.hasAttribute('aria-multiselectable'), false)
})

test('trees expose levels and expansion on items owning child groups', async () => {
	let tree = await mount(List, {
		data: [{value: 'parent', text: 'Parent', children: [{value: 'child', text: 'Child'}]}],
		expanded: ['parent'],
	})

	assert.equal(tree.el.getAttribute('role'), 'tree')
	let parent = tree.el.querySelector('[role="treeitem"]')
	assert.equal(parent.getAttribute('aria-expanded'), 'true')
	assert.equal(parent.getAttribute('aria-level'), '1')
	let child = parent.querySelector('[role="group"] [role="treeitem"]')
	assert.equal(child.getAttribute('aria-level'), '2')
	assert.equal(child.hasAttribute('aria-expanded'), false)
})

test('drop lists expose submenu availability and closed state', async () => {
	let menu = await mount(DropList, {
		data: [{value: 'parent', text: 'Parent', children: [{value: 'child', text: 'Child'}]}],
	})

	assert.equal(menu.el.getAttribute('role'), 'menu')
	let item = menu.el.querySelector('[role="menuitem"]')
	assert.equal(item.getAttribute('aria-haspopup'), 'menu')
	assert.equal(item.getAttribute('aria-expanded'), 'false')
})

test('drop lists reveal the first selected branch at each level without expanding it', async t => {
	t.mock.method(popup.prototype, 'alignPopup', () => {})
	let connected = t.mock.method(scrollTo.prototype, 'afterConnectCallback')
	let children = [{value: 1}, {}, {value: 0}, {value: 2}]
	let menu = await mount(DropList, {
		data: [{value: 'other'}, {}, {value: 'parent', children}, {value: 'last'}],
		selected: ['last', 2, 0],
		multipleSelect: true,
	}, true)
	let parent = menu.el.querySelector('[aria-haspopup="menu"]')
	let root = connected.mock.calls[0].this

	assert.equal(await root.options.target(root.el), parent)
	assert.deepEqual(menu.expanded, [])

	dispatch(parent, 'keydown', {key: 'Enter'})
	await UpdateQueue.untilComplete()
	let submenu = connected.mock.calls[1].this
	assert.equal(await submenu.options.target(submenu.el), submenu.el.querySelectorAll('.list-item')[1])

	await change(menu, {selected: ['last']})
	assert.equal(await submenu.options.target(submenu.el), null)
	dispatch(parent, 'keydown', {key: 'Escape'})
})

/** Creates a single text row using the framework's built-in template. */
function renderTextRow(item) {
	return new CompiledTemplateResult(TextTemplateMaker, [item ?? '?'], null)
}

for (let RepeatClass of [PartialRepeat, LiveRepeat]) {
	test(`${RepeatClass.name} reconnects to the current container and removes unloaded rows`, async () => {
		let repeat = await mount(RepeatClass, {
			data: ['A', 'B', 'C'],
			reservedCount: 2,
			renderFn: renderTextRow,
		}, true)
		assert.equal(repeat.el.textContent, 'AB')

		await repeat.remove()
		let host = document.createElement('section')
		document.body.append(host)
		repeat.appendTo(host)
		await UpdateQueue.untilComplete()
		assert.equal(repeat.scroller, host)
		assert.equal(repeat.renderer.scroller, host)
		assert.equal(repeat.renderer.dataCount, 3)

		await change(repeat, {data: null})
		assert.equal(repeat.el.textContent, '')
		assert.equal(repeat.endIndex, 0)
		await change(repeat, {data: ['X', 'Y']})
		assert.equal(repeat.el.textContent, 'XY')
	})
}

test('repeat removal waits for child transitions and respects the exclusive visible end', async t => {
	let repeat = await mount(PartialRepeat, {data: [], renderFn: renderTextRow}, true)
	t.mock.method(repeat, 'getStartVisibleIndex', () => 2)
	t.mock.method(repeat, 'getEndVisibleIndex', () => 5)
	assert.equal(repeat.isIndexVisible(4), true)
	assert.equal(repeat.isIndexVisible(5), false)

	let {promise, resolve} = Promise.withResolvers()
	t.mock.method(repeat.$contentSlot, 'beforeDisconnectCallback', () => promise)
	let removal = repeat.remove(true)
	assert.equal(repeat.el.parentElement, document.body)
	resolve()
	await removal
	assert.equal(repeat.el.parentElement, null)
})

test('a remote count starts page rendering without a local data array', {timeout: 5000}, async () => {
	new SSR('/')
	let rows = ['A', 'B', 'C']
	let repeat = new AsyncLiveRepeat()
	repeat.dataLoader = new PageDataLoader(2, () => rows.length, (start, end) => rows.slice(start, end))
	repeat.renderFn = renderTextRow
	repeat.reservedCount = 2
	components.push(repeat)

	// The server DOM skips automatic requests. Start the same count request as the client.
	let {promise, resolve} = Promise.withResolvers()
	repeat.on('freshly-updated', resolve)
	repeat.appendTo(document.body)
	await repeat.updateDataCount()
	await promise
	await UpdateQueue.untilComplete()
	assert.equal(repeat.data, null)
	assert.equal(repeat.renderer.dataCount, 3)
	assert.equal(repeat.el.textContent, 'AB')
})

test('virtual submenus use the inner popup scroller after slot placement', async t => {
	t.mock.method(popup.prototype, 'alignPopup', () => {})
	let onConnected = PartialRepeat.prototype.onConnected
	let scrollers = new Map()
	t.mock.method(PartialRepeat.prototype, 'onConnected', function () {
		scrollers.set(this, this.el.closest('.popup-inner'))
		onConnected.call(this)
	})

	let menu = await mount(DropList, {
		partialRenderingScrollerSelector: '.drop-list',
		data: [{value: 'parent', children: Array.from({length: 80}, (_, value) => ({value}))}],
	}, true)
	let parent = menu.el.querySelector('.list-item')

	dispatch(parent, 'keydown', {key: 'Enter'})
	await UpdateQueue.untilComplete()
	let inner = document.querySelector('.drop-list-subsection > .popup-inner')
	let repeat = PartialRepeat.from(inner.querySelector('.list-partial-repeat'))
	assert.equal(scrollers.get(repeat), inner)
	assert.equal(repeat.renderer.scroller, inner)
	assert.equal(repeat.renderer.dataCount, 80)
	assert.ok(repeat.el.querySelector('.list-item'))
	dispatch(parent, 'keydown', {key: 'Escape'})
})

test('select reveals its current option until keyboard navigation takes over', async t => {
	t.mock.method(popup.prototype, 'alignPopup', () => {})
	let connected = t.mock.method(scrollTo.prototype, 'afterConnectCallback')
	let select = await mount(Select, {
		data: [{value: 'first', text: 'First'}, {value: 'second', text: 'Second'}],
		value: 'second',
	}, true)

	dispatch(select.el, 'keydown', {key: 'Enter'})
	await UpdateQueue.untilComplete()
	let list = connected.mock.calls[0].this
	assert.equal(await list.options.target(list.el), select.listEl.querySelector('.list-item.selected'))

	dispatch(select.el, 'keydown', {key: 'ArrowDown'})
	assert.equal(await list.options.target(list.el), null)
	dispatch(select.el, 'keydown', {key: 'Escape'})
})

test('Enter toggles a drop list submenu and clicks a focused leaf once', async () => {
	let menu = await mount(DropList, {
		selectable: true,
		data: [
			{value: 'parent', text: 'Parent', children: [{value: 'child', text: 'Child'}]},
			{value: 'leaf', text: 'Leaf', children: []},
		],
	}, true)
	let [parent, leaf] = menu.el.querySelectorAll('.list-item')
	let enter = {which: 13, key: 'Enter'}
	let clicked = []
	menu.on('click-item', value => clicked.push(value))

	assert.equal(parent.getAttribute('tabindex'), '0')
	parent.focus()

	assert.equal(dispatch(parent, 'keydown', enter).defaultPrevented, true)
	assert.equal(parent.getAttribute('aria-expanded'), 'true')
	assert.deepEqual(menu.expanded, ['parent'])

	dispatch(parent, 'keydown', {...enter, repeat: true})
	dispatch(parent.querySelector('.list-row'), 'keydown', enter)
	assert.equal(parent.getAttribute('aria-expanded'), 'true')

	dispatch(parent, 'keydown', enter)
	assert.equal(parent.getAttribute('aria-expanded'), 'false')
	assert.deepEqual(menu.expanded, [])
	assert.deepEqual(menu.selected, [])

	leaf.focus()
	assert.equal(dispatch(leaf, 'keydown', enter).defaultPrevented, true)
	dispatch(leaf, 'keydown', {...enter, repeat: true})
	assert.deepEqual(clicked, ['leaf'])
	assert.deepEqual(menu.selected, ['leaf'])
	assert.equal(leaf.hasAttribute('aria-expanded'), false)
})

test('after Enter opens a submenu, Down enters its first item and Up its last', async () => {
	let menu = await mount(DropList, {
		selectable: true,
		data: [
			{value: 'parent', children: [{}, {value: 'first'}, {value: 'last'}, {}]},
			{value: 'sibling'},
		],
	}, true)
	let parent = menu.el.querySelector('.list-item')
	parent.focus()

	for (let [key, expected] of [['ArrowDown', 'first'], ['ArrowUp', 'last']]) {
		dispatch(parent, 'keydown', {key: 'Enter'})
		assert.equal(menu.keyNavigator.current?.value, 'parent')
		assert.equal(dispatch(parent, 'keydown', {key}).defaultPrevented, true)
		assert.equal(menu.keyNavigator.current?.value, expected)
		assert.equal(parent.getAttribute('aria-expanded'), 'true')
		assert.deepEqual(menu.selected, [])
		dispatch(parent, 'keydown', {key: 'Escape'})
	}
})

test('root drop lists accept keys from the page or popup trigger only while connected', async t => {
	let host = await mount(Popup, {triangle: false}, true)
	let trigger = document.createElement('button')
	let input = document.createElement('input')
	document.body.append(trigger, input)
	t.mock.method(host, 'getTriggerElement', () => trigger)
	let close = t.mock.method(host, 'close', () => {})
	let restore = t.mock.method(trigger, 'focus', () => {})

	let menu = new DropList(document.createElement('div'))
	menu.data = [{}, {value: 'first'}, {}, {value: 'last'}, {}]
	host.el.querySelector('.popup-inner').append(menu.el)
	components.push(menu)
	await menu.connectManually()
	await UpdateQueue.untilComplete()

	let [first, last] = menu.el.querySelectorAll('.list-item')
	let focusFirst = t.mock.method(first, 'focus', () => {})
	let focusLast = t.mock.method(last, 'focus', () => {})
	let down = {key: 'ArrowDown'}
	assert.equal(dispatch(input, 'keydown', down).defaultPrevented, false)
	assert.equal(dispatch(trigger, 'keydown', {...down, ctrlKey: true}).defaultPrevented, false)
	assert.equal(dispatch(document.body, 'keydown', down).defaultPrevented, true)
	assert.equal(focusFirst.mock.callCount(), 1)
	assert.equal(dispatch(trigger, 'keydown', {key: 'ArrowUp'}).defaultPrevented, true)
	assert.equal(focusLast.mock.callCount(), 1)
	assert.equal(dispatch(host.el, 'keydown', {key: 'Escape'}).defaultPrevented, true)
	assert.equal(close.mock.callCount(), 1)
	assert.equal(restore.mock.callCount(), 1)

	await menu.remove(false)
	assert.equal(dispatch(trigger, 'keydown', down).defaultPrevented, false)
	assert.equal(dispatch(document.body, 'keydown', down).defaultPrevented, false)
})

test('hover and click submenus accept arrows without taking input keys or leaving listeners behind', async t => {
	t.mock.method(popup.prototype, 'alignPopup', () => {})

	for (let trigger of ['hover', 'click']) {
		let menu = await mount(DropList, {
			popupOptions: {trigger, showDelay: 0},
			data: [{value: 'parent', children: [{}, {value: 'first'}, {value: 'last'}, {}]}],
		}, true)
		let parent = menu.el.querySelector('.list-item')
		let input = document.createElement('input')
		document.body.append(input)

		for (let [key, expected] of [['ArrowDown', 'first'], ['ArrowUp', 'last'], ['ArrowRight', 'first']]) {
			dispatch(parent, trigger === 'hover' ? 'pointerenter' : 'click', {pointerType: 'mouse'})
			await new Promise(resolve => setTimeout(resolve, 0))
			await UpdateQueue.untilComplete()
			assert.equal(parent.getAttribute('aria-expanded'), 'true')
			assert.equal(dispatch(input, 'keydown', {key}).defaultPrevented, false)
			assert.equal(dispatch(document.body, 'keydown', {key, ctrlKey: true}).defaultPrevented, false)
			assert.equal(dispatch(document.body, 'keydown', {key}).defaultPrevented, true)
			assert.equal(menu.keyNavigator.current?.value, expected)

			assert.equal(dispatch(document.body, 'keydown', {key: 'Escape'}).defaultPrevented, true)
			assert.equal(parent.getAttribute('aria-expanded'), 'false')
			assert.equal(dispatch(document.body, 'keydown', {key}).defaultPrevented, false)
		}

		input.remove()
	}
})

test('an external input navigates list levels without moving focus or taking editing keys', async () => {
	let list = await mount(List, {
		selectable: true,
		data: [
			{value: 'a', text: 'A', children: [{}, {value: 'child', text: 'Child'}]},
			{},
			{value: 'b', text: 'B'},
		],
	}, true)
	let input = document.createElement('input')
	document.body.append(input)
	await change(list, {keyComeFrom: input})
	input.focus()

	let press = key => dispatch(input, 'keydown', {key})
	let highlighted = () => list.el.querySelector('.arrow-selected .list-row')?.textContent
	assert.equal(press('Home').defaultPrevented, false)
	press('ArrowDown')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'A')
	press('End')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'B')

	press('ArrowDown')
	press('ArrowRight')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'Child')
	press('ArrowLeft')
	press('ArrowRight')
	press('Enter')
	assert.deepEqual(list.selected, ['child'])

	press('Escape')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), undefined)
	assert.equal(press('ArrowLeft').defaultPrevented, false)
	input.remove()
})

test('drop list navigation wraps, skips separators and closes an open branch', async () => {
	let openings = []
	let menu = await mount(DropList, {
		popupOptions: {onOpenedChange: opened => openings.push(opened)},
		data: [
			{value: 'a', children: [{value: 'child'}]},
			{},
			{value: 'b'},
			{value: 'c'},
		],
	}, true)
	let rows = menu.el.querySelectorAll('.list-item')
	let [a, b, c] = rows
	let focused = []
	rows.forEach((row, index) => row.addEventListener('focus', () => focused.push(index)))

	b.focus()
	assert.equal(menu.keyNavigator.current?.value, 'b')
	focused.length = 0
	dispatch(a, 'keydown', {key: 'ArrowDown'})
	dispatch(b, 'keydown', {key: 'End'})
	dispatch(c, 'keydown', {key: 'ArrowDown'})
	dispatch(a, 'keydown', {key: 'ArrowUp'})
	dispatch(c, 'keydown', {key: 'Home'})
	assert.deepEqual(focused, [1, 2, 0, 2, 0])

	dispatch(a, 'keydown', {key: 'ArrowRight'})
	assert.deepEqual(menu.expanded, ['a'])
	assert.equal(menu.keyNavigator.current?.value, 'child')
	assert.equal(dispatch(a, 'keydown', {key: 'Escape'}).defaultPrevented, true)
	assert.deepEqual(menu.expanded, [])
	assert.deepEqual(openings, [true, false])
})

test('modal and dialog labels reference their rendered titles', async () => {
	translations.addData('en', {close: 'Close'})
	let modal = await mount(Modal, {title: 'Preferences'})
	let modalPanel = modal.el.querySelector('[role="dialog"]')
	assert.equal(modalPanel.getAttribute('aria-modal'), 'true')
	assert.equal(modalPanel.querySelector('.modal-close').getAttribute('aria-label'), 'Close')
	let modalTitle = modalPanel.getAttribute('aria-labelledby')
	assert.equal(modal.el.querySelector('#' + modalTitle).textContent, 'Preferences')
	let dialog = await mount(Dialog, {
		options: {title: 'Confirm', message: 'Continue?'},
	})
	let panel = dialog.el.querySelector('[role="dialog"]')
	assert.equal(panel.getAttribute('aria-modal'), 'true')
	let title = panel.getAttribute('aria-labelledby')
	assert.equal(dialog.el.querySelector('#' + title).textContent.trim(), 'Confirm')
	let message = panel.getAttribute('aria-describedby')
	assert.equal(dialog.el.querySelector('#' + message).textContent.trim(), 'Continue?')
})

test('dialogs with structured content omit the flattened description', async () => {
	let dialog = await mount(Dialog, {
		options: {title: 'Details', message: 'Review these items', list: ['First', 'Second']},
	})
	let panel = dialog.el.querySelector('[role="dialog"]')
	assert.equal(panel.hasAttribute('aria-describedby'), false)
	assert.equal(panel.hasAttribute('aria-labelledby'), true)
})

test('indeterminate loading has a label and hides decorative SVGs', async () => {
	let loader = await mount(Loader, {ariaLabel: 'Loading records'})
	assert.equal(loader.el.getAttribute('role'), 'progressbar')
	assert.equal(loader.el.getAttribute('aria-label'), 'Loading records')
	assert.equal(loader.el.hasAttribute('aria-valuenow'), false)
	assert.equal(loader.el.querySelector('svg').getAttribute('aria-hidden'), 'true')
})

test('loader uses the current locale by default and accepts an override', async () => {
	let previousLocale = translations.locale
	translations.addData('en-test-loader', {loading: 'Loading test'})
	translations.addData('zh-test-loader', {loading: '加载测试'})

	try {
		translations.locale = 'en-test-loader'
		let loader = await mount(Loader)
		assert.equal(loader.el.getAttribute('aria-label'), 'Loading test')
		translations.locale = 'zh-test-loader'
		trackSet(translations, 'locale')
		await UpdateQueue.untilComplete()
		assert.equal(loader.el.getAttribute('aria-label'), '加载测试')
		await change(loader, {ariaLabel: 'Custom label'})
		assert.equal(loader.el.getAttribute('aria-label'), 'Custom label')
	}
	finally {
		translations.locale = previousLocale
		trackSet(translations, 'locale')
	}
})

test('dropdown exposes false and true expansion states', async () => {
	let dropdown = await mount(Dropdown, {popupRole: 'menu'})
	assert.equal(dropdown.el.getAttribute('role'), 'button')
	assert.equal(dropdown.el.getAttribute('aria-haspopup'), 'menu')
	assert.equal(dropdown.el.getAttribute('aria-expanded'), 'false')
	dropdown.opened = true
	assert.equal(dropdown.el.getAttribute('aria-expanded'), 'true')
	dropdown.opened = false
	assert.equal(dropdown.el.getAttribute('aria-expanded'), 'false')
})

/** Opens real compiled tooltip roots through the popup binding, without browser layout. */
function popupFixture(t) {
	new SSR('/')
	let trigger = document.createElement('button')
	document.body.append(trigger)
	let binding = new popup(trigger, {})
	let hint = new tooltip(trigger, {})
	let align = t.mock.method(binding, 'alignPopup', () => {})
	t.after(() => binding.hidePopup(true))

	return {binding, align, content: text => hint.popupRenderer(text)}
}


test('popup accepts synchronous and immediately resolved roots', async t => {
	let {binding, content, align} = popupFixture(t)
	binding.update(() => content('First'))
	await UpdateQueue.runUntilSettled(async () => binding.showPopup())
	assert.equal(binding.popup.el.textContent, 'First')

	await UpdateQueue.runUntilSettled(async () => binding.update(async () => content('Second')))
	assert.equal(binding.popup.el.textContent, 'Second')
	assert.equal(align.mock.calls.length, 2)
})

test('popup shows the latest asynchronous root without waiting for stale content', async t => {
	let {binding, content} = popupFixture(t)
	let first = Promise.withResolvers()
	let second = Promise.withResolvers()
	binding.update(() => first.promise)
	binding.showPopup()
	await UpdateQueue.untilComplete()
	assert.equal(binding.opened, true)
	assert.equal(binding.popup, null)

	binding.update(() => second.promise)
	await UpdateQueue.untilComplete()
	second.resolve(content('Second'))
	await second.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.popup.el.textContent, 'Second')

	first.resolve(content('First'))
	await first.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.popup.el.textContent, 'Second')
})

test('reactive popup renderers discard superseded promises and keep their context', async t => {
	let {binding, content} = popupFixture(t)
	let first = Promise.withResolvers()
	let next = Promise.withResolvers()
	let context = binding.context
	context.request = first.promise

	binding.update(function() {
		trackGet(this, 'request')
		return this.request
	})
	binding.showPopup()
	await UpdateQueue.untilComplete()
	await change(context, {request: next.promise})

	first.resolve(content('Stale'))
	await first.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.popup, null)

	next.resolve(content('Current'))
	await next.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.popup.el.textContent, 'Current')
})

test('leaving a trigger cancels a pending popup before a rapid reopen', async t => {
	let {binding, content, align} = popupFixture(t)
	let request = Promise.withResolvers()
	binding.update(request.promise, {trigger: 'hover', touchFallback: false, key: 'reopen-test'})
	await binding.afterConnectCallback()
	binding.showPopup()
	await UpdateQueue.untilComplete()
	binding.el.dispatchEvent(new DOMEvent('mouseleave'))
	assert.equal(binding.opened, false)

	binding.update(() => content('New'), {key: 'reopen-test'})
	await UpdateQueue.runUntilSettled(async () => binding.showPopup())
	request.resolve(content('Old'))
	await request.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.popup.el.textContent, 'New')
	assert.equal(align.mock.calls.length, 1)
	binding.beforeDisconnectCallback()
})

test('popup ignores a late result after the trigger disconnects', async t => {
	let {binding, content, align} = popupFixture(t)
	let request = Promise.withResolvers()
	binding.update(request.promise)
	binding.showPopup()
	await UpdateQueue.untilComplete()
	binding.beforeDisconnectCallback()
	request.resolve(content('Late'))
	await request.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.opened, false)
	assert.equal(align.mock.calls.length, 0)
})

test('shared hover popups skip the show delay until the leave transition ends', async t => {
	let {binding, content} = popupFixture(t)
	let other = new popup(document.createElement('button'), {})
	t.mock.method(other, 'alignPopup', () => {})
	t.after(() => other.hidePopup(true))
	let options = {key: 'leaving-test', trigger: 'hover', showDelay: 500}
	binding.update(() => content('First'), options)
	other.update(() => content('Second'), options)
	await UpdateQueue.runUntilSettled(async () => binding.showPopup())

	let host = binding.rendered
	let leave = Promise.withResolvers()
	let slot = host.$contentSlot
	let disconnect = slot.beforeDisconnectCallback.bind(slot)
	t.mock.method(slot, 'beforeDisconnectCallback', param => {
		disconnect(param)
		return leave.promise
	}, {times: 1})
	binding.hidePopup()
	assert.equal(binding.opened, false)
	assert.equal(host.disconnecting, true)

	other.showPopupLater()
	await new Promise(resolve => setTimeout(resolve, 0))
	assert.equal(other.opened, true)
	leave.resolve()
	await UpdateQueue.untilComplete()
	assert.equal(other.rendered, host)
	assert.equal(other.popup.el.textContent, 'Second')

	other.hidePopup(true)
	let show = t.mock.method(binding.state, 'willShow')
	binding.showPopupLater()
	assert.equal(show.mock.calls[0].arguments[0], options.showDelay)
})

test('shared popups transfer ownership while the first renderer is pending', async t => {
	let {binding, content, align} = popupFixture(t)
	let other = new popup(document.createElement('button'), {})
	t.mock.method(other, 'alignPopup', () => {})
	t.after(() => other.hidePopup(true))
	let request = Promise.withResolvers()
	let options = {key: 'async-test'}
	binding.update(request.promise, options)
	binding.showPopup()
	await UpdateQueue.untilComplete()
	let host = binding.rendered

	other.update(() => content('Current'), options)
	other.showPopup()
	await UpdateQueue.untilComplete()
	assert.equal(other.rendered, host)
	assert.equal(binding.opened, false)
	request.resolve(content('Obsolete'))
	await request.promise
	await UpdateQueue.untilComplete()
	assert.equal(align.mock.calls.length, 0)
	assert.equal(other.popup.el.textContent, 'Current')
})

test('disabling a pending popup discards the result', async t => {
	let {binding, content, align} = popupFixture(t)
	let request = Promise.withResolvers()
	binding.update(request.promise)
	binding.showPopup()
	await UpdateQueue.untilComplete()
	binding.update(null)
	request.resolve(content('Disabled'))
	await request.promise
	await UpdateQueue.untilComplete()
	assert.equal(binding.opened, false)
	assert.equal(align.mock.calls.length, 0)
})

test('empty and rejected popup results close without alignment', async t => {
	let {binding, align} = popupFixture(t)
	let warning = t.mock.method(console, 'warn', () => {})
	let failure = new Error('Renderer failed')

	for (let value of [null, failure]) {
		let request = Promise.withResolvers()
		binding.update(request.promise)
		binding.showPopup()
		await UpdateQueue.untilComplete()

		if (value) {
			request.reject(value)
		}
		else {
			request.resolve(null)
		}

		await request.promise.catch(() => {})
		await UpdateQueue.untilComplete()
		assert.equal(binding.opened, false)
		assert.equal(binding.popup, null)
	}

	assert.equal(warning.mock.calls[0].arguments[0], failure)
	assert.equal(align.mock.calls.length, 0)
})

test('popup owns expansion only while enabled, including across disconnect and reconnect', async () => {
	new SSR('/')
	let trigger = document.createElement('button')
	let binding = new popup(trigger, {})
	let hint = new tooltip(trigger, {})
	let renderer = () => null

	binding.update(renderer, {ariaExpanded: true})
	await binding.afterConnectCallback()
	binding.showPopup()
	hint.update('Help')
	await hint.afterConnectCallback()
	hint.beforeDisconnectCallback()
	assert.equal(trigger.getAttribute('aria-expanded'), 'true')

	binding.beforeDisconnectCallback()
	assert.equal(trigger.hasAttribute('aria-expanded'), false)
	await binding.afterConnectCallback()
	assert.equal(trigger.getAttribute('aria-expanded'), 'false')
	binding.update(renderer, {ariaExpanded: false})
	assert.equal(trigger.hasAttribute('aria-expanded'), false)

	binding.update(renderer, {ariaExpanded: true})
	binding.update(null, {ariaExpanded: true})
	assert.equal(trigger.hasAttribute('aria-expanded'), false)
	binding.beforeDisconnectCallback()
})

test('fillDetails renders locally on connect and preserves the disclosure across updates', async () => {
	new SSR('/')
	let trigger = document.createElement('div')
	let context = {name: 'First item'}
	let binding = new popup(trigger, context)
	let renderer = function() {
		trackGet(this, 'name')
		return this.name
	}
	let options = {fillDetails: true, key: 'shared'}
	binding.update(renderer)
	await binding.afterConnectCallback()
	assert.equal(trigger.querySelector('details'), null)

	binding.update(renderer, options)
	await UpdateQueue.untilComplete()
	let details = trigger.querySelector('details')
	assert.equal(details.firstChild.nodeType, 3)
	assert.equal(details.textContent, 'First item')
	assert.equal(details.hasAttribute('open'), false)
	assert.equal(binding.opened, false)
	context.name = 'Second item'
	trackSet(context, 'name')
	await UpdateQueue.untilComplete()
	assert.equal(trigger.querySelector('details'), details)
	assert.equal(details.textContent, 'Second item')

	binding.beforeDisconnectCallback()
	await binding.afterConnectCallback()
	await UpdateQueue.untilComplete()
	assert.equal(trigger.querySelectorAll('details').length, 1)
	assert.equal(trigger.querySelector('details'), details)
	assert.equal(details.textContent, 'Second item')
	binding.beforeDisconnectCallback()
})

test('fillDetails keeps child triggers but never renders nested tooltip copies', async () => {
	new SSR('/')
	let container = document.createElement('details')
	let outer = document.createElement('div')
	container.append(outer)
	let inner = document.createElement('a')
	inner.href = '#item=42'
	inner.textContent = 'Item'
	let content = document.createElement('details')
	content.append(inner)

	let parent = new popup(outer, {})
	parent.update(() => content, {fillDetails: true})
	await parent.afterConnectCallback()
	await UpdateQueue.untilComplete()

	let calls = 0
	let nested = new popup(inner, {})
	nested.update(() => { calls++; return 'Nested tooltip' }, {fillDetails: true})
	await nested.afterConnectCallback()
	await UpdateQueue.untilComplete()
	assert.equal(outer.querySelector('details[hidden] a'), inner)
	assert.equal(inner.getAttribute('href'), '#item=42')
	assert.equal(inner.querySelector('details'), null)
	assert.equal(calls, 0)
	nested.beforeDisconnectCallback()
	parent.beforeDisconnectCallback()
})

test('SSR cleans presentation and hydration attributes inside generated popup disclosures', async () => {
	let ssr = new SSR('/')
	let trigger = document.createElement('div')
	trigger.innerHTML = '<span class="chip" style="color: blue" com html><!--outside-->Item</span>'
	let content = document.createElement('div')
	content.setAttribute('com', '')
	content.innerHTML = '<!--before--><b class="quality" style="color: green" html ssr-clean ssr iid="12" data-id="42"><a href="#armor" aria-label="Armor rating">Armor</a><!--inside--></b><!--after-->'
	let binding = new popup(trigger, {})
	binding.update(() => content, {fillDetails: true})
	await binding.afterConnectCallback()

	let output = document.createElement('div')
	output.innerHTML = await ssr.render(trigger)
	let details = output.querySelector('details[hidden]')
	assert.equal(details.innerHTML, '<div><b><a href="#armor" aria-label="Armor rating">Armor</a></b></div>')
	assert.deepEqual([...details.getAttributeNames()], ['hidden'])
	let sibling = output.querySelector('span')
	assert.ok(sibling.hasAttribute('com') && sibling.hasAttribute('html'))
	assert.equal(sibling.className, 'chip')
	assert.ok(sibling.hasAttribute('style'))
	assert.ok(content.querySelector('b.quality[style][ssr-clean]'))
	assert.equal(sibling.firstChild.nodeType, 8)
	assert.ok(content.hasAttribute('com'))
	binding.beforeDisconnectCallback()
})

test('fillDetails appends directly to an authored disclosure and preserves its summary', async () => {
	new SSR('/')
	let trigger = document.createElement('div')
	trigger.innerHTML = '<details open><summary>Properties</summary></details>'
	let binding = new popup(trigger, {})
	let content = document.createElement('div')
	content.textContent = 'Current'
	binding.update(() => content, {fillDetails: true})
	await binding.afterConnectCallback()
	await UpdateQueue.untilComplete()
	assert.equal(content.parentElement, trigger.querySelector('details'))
	assert.equal(trigger.querySelector('slot'), null)
	assert.equal(trigger.textContent, 'PropertiesCurrent')
	assert.equal(trigger.querySelector('details').hasAttribute('open'), true)
	binding.beforeDisconnectCallback()
})

test('table headers expose sortable and active ordering states', async () => {
	let ssr = new SSR('/')
	let table = new Table(document.createElement('div'))
	let column = {name: 'name', title: 'Name', orderBy: 'name'}
	let container = document.createElement('div')
	container.innerHTML = await ssr.render(table.renderColumn(column, 0))
	let header = container.querySelector('[role="columnheader"]')
	assert.equal(header.getAttribute('aria-sort'), 'none')
	assert.equal(header.hasAttribute('aria-colindex'), false)
	table.orderName = 'name'
	table.orderDirection = 'desc'
	container.innerHTML = await ssr.render(table.renderColumn(column, 0))
	assert.equal(container.querySelector('[role="columnheader"]').getAttribute('aria-sort'), 'descending')
})

test('table row indices are only supplied for virtual rows', async () => {
	let ssr = new SSR('/')
	let table = new Table(document.createElement('div'))
	let container = document.createElement('div')
	container.innerHTML = await ssr.render(table.renderHead())
	assert.equal(container.querySelector('[role="row"]').hasAttribute('aria-rowindex'), false)
	container.innerHTML = await ssr.render(table.renderRow({}, 0))
	assert.equal(container.querySelector('[role="row"]').hasAttribute('aria-rowindex'), false)
	table.live = true
	container.innerHTML = await ssr.render(table.renderHead())
	assert.equal(container.querySelector('[role="row"]').getAttribute('aria-rowindex'), '1')
})


for (let Repeat of [PartialRepeat, LiveRepeat]) {
	test(`table uses full row indices for ${Repeat.name} cells and clicks`, async t => {
		t.mock.getter(Table.prototype, 'usePartialRows', () => Repeat === PartialRepeat)
		let data = Array.from({length: 20}, (_, index) => ({index}))
		let store = new Store({data})
		store.onCreated()
		store.onConnected()
		t.after(() => store.onWillDisconnect())

		let table = await mount(Table, {
			store,
			rowSelectable: true,
			live: true,
			partialScrollerSelector: '.table-body',
			reservedCount: 3,
			columns: [{title: 'Index', renderer: (_, index) => String(index)}],
		})
		assert.equal(table.repeatRef.constructor, Repeat)
		table.repeatRef.setStartVisibleIndex(10)
		await UpdateQueue.untilComplete()

		let row = table.el.querySelector('.table-row')
		assert.equal(row.getAttribute('aria-rowindex'), '12')
		assert.equal(row.querySelector('.table-cell').textContent, '10')

		// Route the click locally because the server DOM has no browser delegation root.
		DOMEvents.refreshDelegation(row)
		dispatch(row, 'click')
		assert.deepEqual([...table.selections.getSelected()], [data[10]])
	})
}


/** Dispatch a bubbling input event through the compiled bindings and native ancestors. */
function dispatch(target, type, properties = {}) {
	let event = new DOMEvent(type, {bubbles: true, cancelable: true})
	Object.assign(event, properties)
	target.dispatchEvent(event)
	return event
}


test('modal mask and close presses cannot reach document popup dismissal', async () => {
	translations.addData('en', {close: 'Close'})
	let modal = await mount(Modal, {}, true)
	let received = []
	let record = event => received.push(event.type)
	document.addEventListener('mousedown', record)
	document.addEventListener('click', record)
	try {
		let mask = modal.el.querySelector('.modal-mask')
		dispatch(mask, 'mousedown')
		dispatch(mask, 'click')
		dispatch(modal.el.querySelector('.modal-close'), 'mousedown')
		assert.deepEqual(received, [])

		dispatch(modal.el.querySelector('.modal-title'), 'mousedown')
		assert.deepEqual(received, ['mousedown'])
	}
	finally {
		document.removeEventListener('mousedown', record)
		document.removeEventListener('click', record)
	}
})


test('clear controls act locally before surrounding native click handlers', async () => {
	translations.addData('en', {clear_search: 'Clear search'})
	for (let [Com, field, selector] of [
		[Search, 'value', '.search-clear-icon'],
		[Select, 'inputtedText', '.select-clear-icon'],
	]) {
		let control = await mount(Com, {[field]: 'query'}, true)
		let clicks = 0
		control.el.addEventListener('click', () => clicks++)
		dispatch(control.el.querySelector(selector), 'click')
		assert.equal(control[field], '')
		assert.equal(clicks, 0)
	}
})


test('tree expansion skips row clicks', async () => {
	let list = await mount(List, {
		data: [{value: 'parent', text: 'Parent', children: [{value: 'child', text: 'Child'}]}],
	}, true)
	let clicks = 0
	list.el.addEventListener('click', () => clicks++)
	dispatch(list.el.querySelector('.list-toggle-placeholder'), 'click')
	assert.equal(clicks, 0)
	assert.deepEqual(list.expanded, ['parent'])
})


test('list keyboard navigation stops before shortcuts only while connected to the input', async () => {
	let list = await mount(List, {}, true)
	let input = document.createElement('input')
	document.body.append(input)
	let keys = 0
	let shortcut = () => keys++
	document.addEventListener('keydown', shortcut)
	try {
		await change(list, {keyComeFrom: input})
		dispatch(input, 'keydown', {which: 27, key: 'Escape'})
		assert.equal(keys, 0)
		await change(list, {keyComeFrom: null})
		dispatch(input, 'keydown', {which: 27, key: 'Escape'})
		assert.equal(keys, 1)
		await change(list, {keyComeFrom: input})
		await list.remove()
		dispatch(input, 'keydown', {which: 27, key: 'Escape'})
		assert.equal(keys, 2)

		list.appendTo(document.body)
		await UpdateQueue.untilComplete()
		dispatch(input, 'keydown', {which: 27, key: 'Escape'})
		assert.equal(keys, 2)
	}
	finally {
		document.removeEventListener('keydown', shortcut)
		input.remove()
	}
})


test('a non-searchable select navigates from its trigger and commits only on Enter', async t => {
	t.mock.method(popup.prototype, 'alignPopup', () => {})
	let select = await mount(Select, {
		data: [{value: 'a', text: 'Apple'}, {}, {value: 'b', text: 'Berry'}],
	}, true)
	let changes = []
	select.on('change', value => changes.push(value))
	let press = key => dispatch(select.el, 'keydown', {key})
	let highlighted = () => select.listEl?.querySelector('.arrow-selected .list-row')?.textContent

	select.el.focus()
	press('Enter')
	await UpdateQueue.untilComplete()
	assert.equal(select.opened, true)
	assert.equal(press('ArrowDown').defaultPrevented, true)
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'Apple')
	press('ArrowUp')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'Berry')
	assert.equal(select.value, null)
	assert.deepEqual(changes, [])

	press('Enter')
	assert.equal(select.value, 'b')
	assert.deepEqual(changes, ['b'])
	assert.equal(select.opened, false)
	assert.equal(press('ArrowDown').defaultPrevented, false)
})


test('select starts each navigation from the current value and skips separators', async t => {
	t.mock.method(popup.prototype, 'alignPopup', () => {})
	let select = await mount(Select, {
		data: [
			{value: 'a', text: 'Apple'},
			{},
			{value: 'b', text: 'Berry'},
			{value: 'c', text: 'Cherry'},
			{value: 'd', text: 'Date'},
		],
		value: 'b',
	}, true)
	let press = key => dispatch(select.el, 'keydown', {key})
	let highlighted = () => select.listEl.querySelector('.arrow-selected .list-row')?.textContent

	press('Enter')
	await UpdateQueue.untilComplete()
	press('ArrowDown')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'Cherry')
	assert.equal(select.value, 'b')
	press('ArrowDown')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'Date')
	press('Escape')
	await UpdateQueue.untilComplete()

	press('Enter')
	await UpdateQueue.untilComplete()
	press('ArrowUp')
	await UpdateQueue.untilComplete()
	assert.equal(highlighted(), 'Apple')
	press('Enter')
	assert.equal(select.value, 'a')
})


test('Escape dismisses an open select from the trigger or search field without changing the value', async () => {
	for (let searchable of [false, true]) {
		let select = await mount(Select, {
			data: [{value: 'a', text: 'Apple'}],
			value: 'a',
			searchable,
			editing: searchable,
			inputtedText: searchable ? 'ap' : '',
		}, true)
		let target = select.el.querySelector('input') ?? select.el
		let changes = 0
		select.on('change', () => changes++)

		select.opened = true
		assert.equal(dispatch(target, 'keydown', {key: 'Escape', isComposing: true}).defaultPrevented, false)
		assert.equal(select.opened, true)
		assert.equal(dispatch(target, 'keydown', {key: 'Escape'}).defaultPrevented, true)
		assert.equal(select.opened, false)
		await UpdateQueue.untilComplete()

		assert.equal(select.value, 'a')
		assert.equal(changes, 0)
		assert.equal(select.el.querySelector('.select-clear-icon'), null)
		assert.equal(select.el.getAttribute('aria-expanded'), 'false')
		assert.equal(dispatch(select.el, 'keydown', {key: 'Escape'}).defaultPrevented, false)
	}
})


test('select handles its keyboard activation before an ancestor shortcut', async () => {
	let select = await mount(Select, {}, true)
	let prevented
	let shortcut = event => {
		prevented = event.defaultPrevented
		event.stopImmediatePropagation()
	}
	document.body.addEventListener('keydown', shortcut)
	try {
		dispatch(select.el, 'keydown', {which: 13, key: 'Enter'})
		assert.equal(prevented, true)
	}
	finally {
		document.body.removeEventListener('keydown', shortcut)
	}
})
