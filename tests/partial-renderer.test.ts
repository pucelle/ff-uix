import {describe, expect, it, vi} from 'vitest'
import {PartialRenderer} from '../src/components/repeat-helpers/partial-renderer'
import {LiveRenderer} from '../src/components/repeat-helpers/live-renderer'
import {DirectionalOverflowAccessor} from '../src/components/repeat-helpers/directional-overflow-accessor'
import type {Component} from 'lupos.html'


vi.mock('lupos', async importOriginal => ({
	...await importOriginal<typeof import('lupos')>(),
	barrierDOMReading: async () => {},
	barrierDOMWriting: async () => {},
}))
vi.mock('lupos.html', () => ({IN_SSR: false}))


/** Create a renderer with real spacer measurement and deterministic layout offsets. */
function createRenderer() {
	let front = {style: {height: ''}} as HTMLDivElement
	let back = {style: {height: ''}} as HTMLDivElement
	let child = {} as HTMLElement
	let repeat = {children: [child], previousElementSibling: front} as unknown as HTMLElement
	let doa = new DirectionalOverflowAccessor('vertical')
	vi.spyOn(doa, 'getOffset').mockReturnValue(120)
	let measured = vi.fn()
	let options = {
		scroller: {} as HTMLElement,
		slider: repeat,
		repeat,
		context: {} as Component,
		doa,
		updateCallback: vi.fn(),
		onAfterMeasured: measured,
	}
	let renderer = new PartialRenderer(options, front, back)

	renderer['connected'] = true
	renderer.dataCount = 100
	renderer.measurement.setGuessedItemSize(25)
	return {renderer, options, front, back, measured, doa, repeat}
}


describe.each(['partial', 'live'])('%s row positions', kind => {

	/** Creates a ten-row window with five rows visible. */
	function createWindow(): PartialRenderer | LiveRenderer {
		let {renderer: partial, options, repeat} = createRenderer()
		let spacer = {style: {height: ''}} as HTMLDivElement
		Object.assign(repeat, {style: {}, children: Array.from({length: 10}, () => ({}))})
		let renderer = kind === 'partial' ? partial : new LiveRenderer(options, spacer)

		renderer['connected'] = true
		renderer.measurement.setGuessedItemSize(20)
		renderer.measurement.scrollerSize = 100
		renderer.reservedPixels = 100
		renderer.dataCount = 100
		renderer.startIndex = 60
		renderer.endIndex = 70
		vi.spyOn(renderer.measurement, 'checkCoverage').mockResolvedValue(null)
		return renderer
	}

	it('aligns the exclusive end once', async () => {
		let renderer = createWindow()
		vi.spyOn(renderer.measurement, 'measureAfterRendered').mockResolvedValue()
		renderer.setRenderIndex(20, 'end')
		await renderer.update()

		// The partial repeat follows 120 pixels of other content.
		expect(renderer.scroller.scrollTop).toBe(kind === 'partial' ? 440 : 320)
		expect([renderer.startIndex, renderer.endIndex]).toEqual([11, 21])
	})

	it('keeps the viewport when requesting the preceding row with start alignment', async () => {
		let renderer = createWindow()
		vi.spyOn(renderer.measurement, 'measureAfterRendered').mockResolvedValue()
		vi.spyOn(renderer, 'locateVisibleIndex').mockImplementation(edge => edge === 'start' ? 60 : 65)
		vi.spyOn(renderer.doa, 'getEndOuterOffset').mockReturnValue(100)
		vi.spyOn(renderer.doa, 'getEndPadding').mockReturnValue(0)
		renderer.scroller.scrollTop = 1200
		renderer.setRenderIndex(59, 'start', true)
		await renderer.update()

		expect([renderer.startIndex, renderer.endIndex]).toEqual([55, 65])
		expect(renderer.scroller.scrollTop).toBe(1200)
	})

	it('moves the leading edge when a larger window reaches the last row', async () => {
		let renderer = createWindow()
		vi.spyOn(renderer.measurement, 'measureAfterRendered').mockResolvedValue()
		renderer.startIndex = 90
		renderer.endIndex = 100
		renderer.reservedCount = 30
		await renderer.update()

		expect(renderer.startIndex).toBe(70)
		let position = renderer instanceof PartialRenderer
			? renderer.frontSpacer!.style.height
			: renderer.slider.style.top
		expect(position).toBe('1400px')
	})

	it('keeps the first row in place when switching from end to start alignment', async () => {
		let renderer = createWindow()
		let first = {localName: 'div'}
		let slot = {localName: 'slot', firstElementChild: first}
		Object.assign(renderer.repeat, {children: [slot]})
		renderer.alignDirection = 'end'
		renderer.measurement.resetPositions(120)
		let offset = vi.spyOn(renderer.doa, 'getOuterOffset').mockReturnValue(7)
		vi.spyOn(renderer.doa, 'getStartPadding').mockReturnValue(7)

		await renderer['updateContinuously']('start', 60, 71)

		expect(offset).toHaveBeenCalledWith(first, renderer.slider)
		let position = renderer instanceof PartialRenderer
			? renderer.frontSpacer!.style.height
			: renderer.slider.style.top
		expect(position).toBe('120px')
	})

	it('corrects the scroll extent after measuring taller rows', async () => {
		let renderer = createWindow()
		vi.spyOn(renderer.doa, 'getOffset').mockReturnValue(0)
		vi.spyOn(renderer.doa, 'getInnerSize').mockReturnValue(400)
		vi.spyOn(renderer.doa, 'getClientSize').mockReturnValue(400)
		renderer.startIndex = renderer.endIndex = 0
		await renderer.update()

		let extent = renderer instanceof PartialRenderer
			? renderer.measurement.spacerSize + 400
			: renderer.measurement.spacerSize
		expect(extent).toBe(4000)
	})
})


describe('Virtual row updates', () => {
	it('renders a replacement before checking coverage and consumes the scroll state once', async () => {
		let {renderer} = createRenderer()
		Object.assign(renderer.context, {willUpdate: vi.fn()})
		let coverage = vi.spyOn(renderer.measurement, 'checkCoverage').mockResolvedValue(null)
		vi.spyOn(renderer.measurement, 'measureAfterRendered').mockResolvedValue()
		vi.spyOn(renderer.measurement, 'calcStartIndexByScrolled').mockResolvedValue(60)
		renderer.measurement.scrollerSize = 100
		renderer.setRenderIndex(60)
		await renderer.update()

		renderer['onScrollerScroll']()
		renderer.dataCount = 3
		renderer.requestRender()
		await renderer.update()
		expect([renderer.startIndex, renderer.endIndex]).toEqual([0, 3])
		expect(coverage).toHaveBeenLastCalledWith(50, 'start')

		await renderer.update()
		expect(coverage).toHaveBeenLastCalledWith(0, 'start')
	})

	it('uses the final supplied position for both the live spacer and its measurement', async () => {
		let {options} = createRenderer()
		let spacer = {style: {height: ''}} as HTMLDivElement
		let live = new LiveRenderer(options, spacer)
		live['connected'] = true
		live.dataCount = 4
		live.measurement.preEndPositions = [15, 50, 70, 130]
		await live['updateRestSize']()
		expect(spacer.style.height).toBe('130px')
		expect(live.measurement.spacerSize).toBe(130)

		// The mounted last row takes precedence over the supplied estimate.
		live.endIndex = 4
		live.measurement.range.endIndex = 4
		live.measurement.range.endPosition = 145
		await live['updateRestSize']()
		expect(spacer.style.height).toBe('145px')
	})

	it('uses supplied boundaries for jumps, range sizes and slider correction', async () => {
		let {options} = createRenderer()
		let live = new LiveRenderer(options, null)
		let measurement = live.measurement
		measurement.setGuessedItemSize(20)
		measurement.preEndPositions = [100, 120, 140]
		live.scroller.scrollTop = 100

		expect(measurement.calcScrollPosition(1, 'start')).toBe(100)
		expect(measurement.getRangeSize(1, 3)).toBe(40)
		expect(measurement.fixFrontSpacerSize(-10, 1)).toBe(100)
		expect(await measurement.calcStartIndexByScrolled()).toBe(1)
	})

	it.each([false, true])('corrects an end-aligned slider with follower mode set to %s', async follower => {
		let {options, repeat, doa} = createRenderer()
		Object.assign(repeat, {style: {}})
		let live = new LiveRenderer(options, null, follower)
		live['connected'] = true
		live.alignDirection = 'end'
		live.startIndex = 1
		live.endIndex = 3
		live.measurement.preEndPositions = [100, 120, 140]
		live.measurement.scrollerSize = 100
		live.measurement.range.startPosition = -10
		live.measurement.range.endPosition = 30
		live.scroller.scrollTop = 10
		vi.mocked(doa.getOffset).mockReturnValueOnce(-10).mockReturnValueOnce(100)

		await live['afterMeasured']()

		expect(live.slider.style.bottom).toBe('-40px')
		expect(live.scroller.scrollTop).toBe(follower ? 10 : 120)
		expect(live['anchor']).toBeNull()
	})
})


describe('PartialRenderer viewport', () => {
	it('ignores a fully hidden list but checks the unmounted rows inside its spacers', async () => {
		let {renderer, doa} = createRenderer()
		let measurement = renderer.measurement
		measurement.resetPositions(200)
		measurement.spacerSize = 300
		vi.spyOn(doa, 'getClientSize').mockReturnValue(100)

		// The list spans offsets 120 through 720, with mounted rows at 320 through 420.
		for (let [offset, expected] of [
			[0, null],
			[150, 'no-intersection'],
			[300, 'partial-start'],
			[320, null],
			[350, 'partial-end'],
			[500, 'no-intersection'],
			[730, null],
		] as const) {
			renderer.scroller.scrollTop = offset
			expect(await measurement.checkCoverage(0, 'start')).toBe(expected)
		}
	})

	it('checks coverage when an initially empty viewport grows around the first rows', async () => {
		let {renderer, doa} = createRenderer()
		let willUpdate = vi.fn()
		Object.assign(renderer.context, {willUpdate})
		let size = vi.spyOn(doa, 'getClientSize').mockReturnValue(0)

		await renderer['readScrollerSize']()
		renderer.endIndex = 2
		size.mockReturnValue(150)
		await renderer['readScrollerSize']()

		expect(renderer['needToCheckCoverage']).toBe(true)
		expect(willUpdate).toHaveBeenCalledOnce()

		await renderer['readScrollerSize']()
		size.mockReturnValue(100)
		await renderer['readScrollerSize']()
		expect(willUpdate).toHaveBeenCalledOnce()
	})
})


describe('PartialRenderer spacers', () => {
	it('clears the leading spacer when a replacement list starts at its first row', async () => {
		let {renderer, front} = createRenderer()
		renderer.startIndex = 0
		renderer.measurement.resetPositions(317)
		front.style.height = '317px'

		await renderer['afterMeasured']()

		expect(front.style.height).toBe('0px')
		expect(renderer.measurement.range.startPosition).toBe(0)
	})

	it('anchors the old first row when prepending rows', async () => {
		let {renderer} = createRenderer()
		renderer.startIndex = 8
		renderer.measurement.resetPositions(250)

		expect(await renderer['getContinuousPosition'](10)).toBe(200)
		expect(renderer['anchor']?.index).toBe(10)
	})

	it('reduces the front spacer when prepending without dropping the last row', async () => {
		let {renderer, front} = createRenderer()
		renderer.startIndex = 9
		renderer.endIndex = 12
		renderer.reservedCount = 4
		renderer.measurement.resetPositions(225)

		await renderer['updateContinuously']('end', 8, 12)

		expect(front.style.height).toBe('200px')
		expect(renderer['anchor']?.index).toBe(9)
	})

	it('counts a measured expanded row once and invalidates it when the layout width changes', async () => {
		let {renderer, repeat, doa} = createRenderer()
		let data = Array.from({length: 10}, (_, index) => index)
		let rows = [{start: 0, end: 24}, {start: 25, end: 124}, {start: 125, end: 149}]
		Object.assign(repeat, {children: rows})
		vi.spyOn(doa, 'getCrossClientSize').mockReturnValue(480)
		vi.spyOn(doa, 'getInnerSize').mockReturnValue(149)
		vi.spyOn(doa, 'getClientSize').mockReturnValue(149)
		vi.spyOn(doa, 'getOuterOffset').mockImplementation(el => (el as unknown as typeof rows[number]).start)
		vi.spyOn(doa, 'getEndOuterOffset').mockImplementation(el => (el as unknown as typeof rows[number]).end)
		vi.spyOn(doa, 'getScrolled').mockReturnValue(190)
		renderer.measurement.setMeasuredData(data)
		renderer.measurement.measureRenderedItemSizes(0, 3)

		expect(renderer.measurement.getItemPosition(2)).toBe(125)
		expect(renderer.measurement.getSpacerSize(2, 10)).toBe(200)
		expect(await renderer.measurement.calcStartIndexByScrolled()).toBe(1)

		renderer.measurement.setMeasuredData([...data])
		expect(renderer.measurement.getItemPosition(2)).toBe(125)

		vi.mocked(doa.getCrossClientSize).mockReturnValue(360)
		Object.assign(repeat, {children: [{start: 0, end: 24}, {start: 25, end: 49}]})
		await renderer.measurement.measureAfterRendered(2, 4)
		expect(renderer.measurement.getItemPosition(2)).toBe(50)
	})

	it('updates sparse range sums when rows resize or the estimate changes', async () => {
		let {renderer, doa} = createRenderer()
		let measurement = renderer.measurement
		measurement.setMeasuredData(Array.from({length: 1000}, (_, index) => index))
		vi.spyOn(doa, 'getCrossClientSize').mockReturnValue(480)
		vi.spyOn(doa, 'getOuterOffset').mockReturnValue(0)
		let end = vi.spyOn(doa, 'getEndOuterOffset')

		for (let [index, size] of [[500, 80], [1, 25], [500, 65], [999, 20]]) {
			end.mockReturnValue(size)
			measurement.measureRenderedItemSizes(index, index + 1)
		}

		expect(measurement.getRangeSize(0, 1000)).toBe(20050)
		expect(measurement.getRangeSize(499, 502)).toBe(105)
		expect(measurement.getRangeSize(501, 999)).toBe(498 * 20)
		vi.spyOn(doa, 'getScrolled').mockReturnValue(120 + 10005 + 64)
		expect(await measurement.calcStartIndexByScrolled()).toBe(500)
	})

	it.each([
		{endIndex: 100, measuredEndIndex: 70, expected: 0},
		{endIndex: 26, measuredEndIndex: 100, expected: 1850},
		{endIndex: 60, measuredEndIndex: 20, expected: 1000},
	])('uses the current end index $endIndex, not measured index $measuredEndIndex', async config => {
		let {renderer, back} = createRenderer()
		renderer.endIndex = config.endIndex
		renderer.measurement.range.endIndex = config.measuredEndIndex

		await renderer['updateRestSize']()

		expect(back.style.height).toBe(`${config.expected}px`)
		expect(renderer.measurement.spacerSize).toBe(config.expected)
	})

	it.each([
		{startIndex: 20, frontSize: 500, expected: 480},
		{startIndex: 0, frontSize: 30, expected: 0},
		{startIndex: 10, frontSize: 1000, expected: 250},
	])('aligns the front spacer at start index $startIndex', async config => {
		let {renderer, front, measured} = createRenderer()
		renderer.startIndex = config.startIndex
		renderer.measurement.range.startPosition = config.frontSize
		renderer.measurement.range.endPosition = config.frontSize + 650
		renderer['anchor'] = {index: config.startIndex, offset: 100}
		measured.mockImplementation(() => {
			expect(front.style.height).toBe(`${config.expected}px`)
		})

		await renderer['afterMeasured']()

		expect(renderer.measurement.range.startPosition).toBe(config.expected)
		expect(renderer.measurement.range.endPosition).toBe(config.expected + 650)
		expect(renderer['anchor']).toBeNull()
		expect(measured).toHaveBeenCalledOnce()
	})
})
