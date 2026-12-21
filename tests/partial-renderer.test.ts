import {describe, expect, it, vi} from 'vitest'
import {PartialRenderer} from '../src/components/repeat-helpers/partial-renderer'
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
	let repeat = {children: [child]} as unknown as HTMLElement
	let doa = new DirectionalOverflowAccessor('vertical')
	vi.spyOn(doa, 'getOffset').mockReturnValue(120)
	let measured = vi.fn()
	let renderer = new PartialRenderer(
		{} as HTMLElement,
		repeat,
		repeat,
		{} as Component,
		doa,
		() => {},
		measured,
		front,
		back,
	)

	renderer['connected'] = true
	renderer.dataCount = 100
	renderer.setGuessedItemSize(25)
	return {renderer, front, back, measured, doa, repeat}
}


describe('PartialRenderer viewport', () => {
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
		renderer.measurement.setFrontSpacerSize(317)
		front.style.height = '317px'

		await renderer['afterMeasured']()

		expect(front.style.height).toBe('0px')
		expect(renderer.measurement.frontSpacerSize).toBe(0)
	})

	it('anchors the old first row when prepending rows', async () => {
		let {renderer} = createRenderer()
		renderer.startIndex = 8
		renderer.measurement.setFrontSpacerSize(250)

		expect(await renderer['getContinuousPosition'](10, 'end')).toBe(200)
		expect(renderer['needToAlign']?.index).toBe(10)
	})

	it('reduces the front spacer when prepending without dropping the last row', async () => {
		let {renderer, front} = createRenderer()
		renderer.startIndex = 9
		renderer.endIndex = 12
		renderer.reservedCount = 4
		renderer.measurement.setFrontSpacerSize(225)

		await renderer['updateContinuously']('end', 8, 12)

		expect(front.style.height).toBe('200px')
		expect(renderer['needToAlign']?.index).toBe(9)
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

		expect(renderer.measurement.getNormalFrontSpacerSize(2)).toBe(125)
		expect(renderer.measurement.getNormalBackSpacerSize(2, 10)).toBe(200)
		expect(await renderer.measurement.calcStartIndexByScrolled()).toBe(1)

		renderer.measurement.setMeasuredData([...data])
		expect(renderer.measurement.getNormalFrontSpacerSize(2)).toBe(125)

		vi.mocked(doa.getCrossClientSize).mockReturnValue(360)
		Object.assign(repeat, {children: [{start: 0, end: 24}, {start: 25, end: 49}]})
		await renderer.measurement.measureAfterRendered(2, 4)
		expect(renderer.measurement.getNormalFrontSpacerSize(2)).toBe(50)
	})

	it.each([
		{endIndex: 100, measuredEndIndex: 70, expected: 0},
		{endIndex: 26, measuredEndIndex: 100, expected: 1850},
		{endIndex: 60, measuredEndIndex: 20, expected: 1000},
	])('uses the current end index $endIndex, not measured index $measuredEndIndex', async config => {
		let {renderer, back} = createRenderer()
		renderer.endIndex = config.endIndex
		renderer.measurement.indices.endIndex = config.measuredEndIndex

		await renderer['updateRestSize']()

		expect(back.style.height).toBe(`${config.expected}px`)
		expect(renderer.measurement.backSpacerSize).toBe(config.expected)
	})

	it.each([
		{startIndex: 20, frontSize: 500, expected: 480},
		{startIndex: 0, frontSize: 30, expected: 0},
		{startIndex: 10, frontSize: 1000, expected: 250},
	])('aligns the front spacer at start index $startIndex', async config => {
		let {renderer, front, measured} = createRenderer()
		renderer.startIndex = config.startIndex
		renderer.measurement.sliderPositions.startPosition = config.frontSize
		renderer.measurement.sliderPositions.endPosition = config.frontSize + 650
		renderer['needToAlign'] = {index: config.startIndex, scrolled: 0, offset: 100}
		measured.mockImplementation(() => {
			expect(front.style.height).toBe(`${config.expected}px`)
		})

		await renderer['afterMeasured']()

		expect(renderer.measurement.frontSpacerSize).toBe(config.expected)
		expect(renderer.measurement.sliderPositions.endPosition).toBe(config.expected + 650)
		expect(renderer['needToAlign']).toBeNull()
		expect(measured).toHaveBeenCalledOnce()
	})
})
