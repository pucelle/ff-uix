import {Component, css, html, RenderResult, TemplateResult, PerFrameTransitionEasingName, TransitionResult, IN_SSR, RenderResultRenderer} from 'lupos.html'
import {Store} from '../data'
import {computed, DOMEvents, effect, Observed, watch} from 'lupos'
import {Selections, sleep, ListUtils} from 'ff-kit'
import {ColumnWidthResizer} from './table-helpers/column-width-resizer'
import {RemoteStore} from '../data/remote-store'
import {LiveRepeat} from './live-repeat'
import {PartialRepeat} from './partial-repeat'
import {device} from '../tools/device'
import {Repeat} from './repeat'
import {AsyncLiveRepeat} from './live-repeat-async'
import {Icon} from './icon'
import {RectSelection} from './rect-selection'
import {IconOrderAsc, IconOrderDefault, IconOrderDesc} from '../icons'
import {SelectionUtils, LowerIndexWithin} from '../tools'
import {editable} from '../bindings/editable'
import {TableStateCacher, TableStateOptions} from './table-helpers/table-state'
import {watchWidth} from '../bindings/watch-size'


export interface TableEvents {

	/** After column order get changed. */
	'order-change': (columnName: string | null, orderDirection: 'asc' | 'desc' | null) => void

	/** Fires after live data get updated on live mode. */
	'live-updated': () => void

	/** Fires after live data update complete and measured complete. */
	'live-measured': () => void
}


export interface TableColumn<T = any> extends Observed {

	/** 
	 * Give a unique name to each column can help to identify current column.
	 * If omitted, use `column_index` instead.
	 */
	name?: string

	/** Column title, must provided. */
	title: RenderResultRenderer

	/** 
	 * The minimum width of current column.
	 * If omitted, use `minColumnWidth` defined on `<Table>`.
	 */
	minWidth?: number

	/** The maximum width of current column. */
	maxWidth?: number

	/** 
	 * Column basis width.
	 * I omit, 
	 */
	width?: number

	/** 
	 * Column flex value, just like flex grow or shrink of flex layout.
	 * Can be a number, or a pair of `[extendFlex, shrinkFlex]`.
	 */
	flex?: number | [number, number]

	/** 
	 * An order by function to return the value used for ordering,
	 * or a string which is the key of data items.
	 * It must be specified as a string key when work with `RemoteStore`.
	 * Implies column is not orderable if this option is omitted.
	 */
	orderBy?: ListUtils.OrderKey<T> | ListUtils.OrderFunction<T> | ListUtils.OrderRule<T> | ListUtils.Order<T>

	/**
     * Whether enables numeric sorting.
     * Can only apply on string type data value.
     * Default value is `false`.
	 * 
	 * If `orderBy` specified as an rule or order which can contain `numeric`,
	 * this option get ignored.
     */
	orderNumeric?: boolean

	/**
	  * Whether disables case sensitivity.
	  * Can only apply on string type data value.
	  * Default value is `false`.
	  * 
	  * If `orderBy` specified as an rule or order which can contain `numeric`,
	 * this option get ignored.
	  */
	orderIgnoreCase?: boolean

	/** If specified as `true`, will use `desc` order ahead of `asc` when doing ordering. */
	descFirst?: boolean

	/** 
	 * Renderer to render each cell of current column.
	 * It should render content like html`<td>...</td>`.
	 */
	renderer?: (item: T, index: number) => RenderResult

	/** Editor to edit column value, it should render a `<Input>` or `<Select>`. */
	editor?: (item: T, index: number) => RenderResult

	/** 
	 * On commit edited value.
	 * Calls `reshow` if failed to commit and want to re-edit.
	 */
	onEditorCommit?: (item: T, value: any, reshow: () => void) => void

	/** On cancel editing value. */
	onEditorCancel?: () => void

	/** 
	 * Specifies cell content alignment.
	 * Note if you choose to overwrite `renderRow`, this option gonna not work any more,
	 * you must specify `text-align` for cells manually.
	 */
	align?: 'left' | 'right' | 'center'

	/** Class name that will apply to table cell. */
	className?: string
}

/** Key and options for state saving and restoring. */
export interface TableStateControl {
	key: string
	options: TableStateOptions
}


/** 
 * `<Table>` display data items in rows and columns,
 * and enables users to sort, filter and resize on columns.
 * 
 * - `columns` provides data column mode for table view.
 * - `store` provides data and enables filtering and ordering.
 */
export class Table<T = any, E = {}> extends Component<TableEvents & E> {

	static override style = css`
		.table{
			display: flex;
			flex-direction: column;
			height: 200px;
		}

		.table-partial-rows{
			height: auto;
			min-height: 0;

			> .table-body{
				flex: none;
				overflow: visible;

				> .table-table{
					position: static;
				}
			}
		}

		.table-head{
			color: var(--text-color-faint);
			font-weight: bold;
			user-select: none;
			position: relative;
			z-index: 1;
		}

		.table-columns{
			display: flex;
			height: 100%;
		}

		.table-column{
			position: relative;
			display: flex;
			align-items: stretch;
			font-size: calc(1em - 1px);
			padding: 0.2em 0.6em;
			/* --border-color-light */
			border-bottom: 1px solid color-mix(in srgb, var(--border-color) 50%, var(--background));

			&:last-child{
				flex: 1;
				min-width: 0;
			}
		}

		@media not (pointer: coarse) {
			.table-head{
				padding-right: 8px;
			}

			.table-column:last-child{
				padding-right: 8px;
				margin-right: -8px;
			}
		}

		.table-column-left{
			display: flex;
			align-items: center;
			flex: 1;
			max-width: 100%;

			&:hover .table-order{
				visibility: visible;
			}
		}

		.table-column-title{
			flex: 0 1 auto;
			min-width: 0;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.table-column-ordered{
			border-bottom-color: #888;
		}

		.table-order{
			flex: none;
			display: flex;
			visibility: hidden;

			&.current{
				visibility: visible;
			}
		}

		.table-resizer{
			position: relative;
			z-index: 1;
			width: 1.2em;
			margin-left: auto;
			margin-right: -1.2em;
			cursor: e-resize;

			&::before{
				content: '';
				position: absolute;
				left: 8px;
				top: 6px;
				bottom: 6px;
				width: 1px;
				/* --border-color-light */
				background: color-mix(in srgb, var(--border-color) 50%, var(--background));
			}

			&:hover, &.active{
				&::before{
					/* --border-color */
					background: 1px solid var(--border-color);
				}
			}
		}

		.table-body{
			flex: 1;
			overflow-y: scroll;
			overflow-x: hidden;
			position: relative;
			/* --border-color-lighter */
			border-bottom: 1px solid color-mix(in srgb, var(--border-color) 25%, var(--background));
		}

		.table-table{
			table-layout: fixed;
			position: absolute;
			width: 100%;
		}

		.table-row{
			&:last-child{
				.table-cell{
					border-color: transparent;
				}
			}

			&:hover{
				background: var(--hover-background);
			}

			&.selected{
				background: var(--select-background);
			}
		}

		.table-cell{
			vertical-align: middle;
			padding: 0.4em 0.6em;
			border-bottom: 1px solid color-mix(in srgb, var(--border-color) 25%, var(--background));
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			cursor: default;
		}

		.table-resizing-mask{
			position: fixed;
			z-index: 9999;
			left: 0;
			right: 0;
			top: 0;
			bottom: 0;
			cursor: ew-resize;
		}

		/* Set this class name for draggingClassName of :orderable. */
		.table-dragging{
			position: relative;
			display: table;

			.table-cell{
				background: var(--selected-background);
			}
		}

		@media (max-width: 768px) {
			.grid-on-phone{
				.table-head, .table-resizer, colgroup{
					display: none;
				}
				
				.table-table{
					display: block;
				}

				tbody{
					display: block;
				}

				.table-row{
					display: grid;
					align-items: center;
					margin-block: 0.6em;
					padding: 0.4em;
					border-radius: 3px;
					background: color-mix(in srgb, var(--text-color) 5%, transparent);
				}

				.table-cell{
					border-bottom: none;
				}
			}
		}
	`


	/** 
	 * If `true`, will only render the rows that appear in the viewport.
	 * Default value is `false`.
	 * Omit as `true` when work with `RemoteStore`.
	 */
	live: boolean = false

	/** Scroll ancestor for partially rendered rows in the phone grid. */
	partialScrollerSelector: string | null = null

	/**
	* How many pixels to reserve to reduce update frequency when scrolling.
	* On Windows, scroll for 100px each time.
	* So `200px` is a reasonable value.
	* For larger area scrolling, you may set this value to `400~500`.
	*/
	reservedPixels: number = 400

	/** 
	 * How many items to render each time.
	 * Setting it can avoid rendering only one for measurement,
	 * and can render enough items when doing SSR.
	 */
	reservedCount: number = 1

	/** 
	 * Whether each column width can be resized.
	 * Default value is `false`.
	 */
	resizable: boolean = false

	/** 
	 * When paging becomes true, url part `?page=3` will cause
	 * scroll to start index as `reservedCount * 2`.
	 * Note only one paging Component is allowed in each page.
	 * Note you'd better set `reservedCount` to at least 1.5x item count for each page.
	 */
	paging: boolean = false

	/** 
	 * Store to cache data.
	 * Can either be a normal store, or a remote store.
	 */
	store!: Store | RemoteStore

	/** 
	 * Table column configuration, must be provided.
	 * Can either provide as property, or provide by a getter.
	 */
	columns: TableColumn<T>[] = []

	/** Minimum column width in pixels. */
	minColumnWidth: number = 48

	/** Transition for each row to play after inserted or before removed. */
	rowTransition: TransitionResult | null = null

	/** Column name to indicate which column has get ordered. */
	orderName: string | null = null

	/** Current column order direction. */
	orderDirection: 'asc' | 'desc' | null = null

	/** 
	 * Whether can select rows.
	 * Default value is `false`.
	 */
	rowSelectable: boolean = false

	/** 
	 * Whether can select rows by rect selection.
	 * Requires `rowSelectable` to be true to work.
	 * Default value is `false`.
	 * Note recently selection can't work in remote mode.`
	 */
	rowRectSelectable: boolean = false

	/** 
	 * If specified, and select start from element match this selector,
	 * will not start selection.
	 */
	rowRectSelectionIgnoreSelector: string | null = null

	/** 
	 * Guess an item size for first-time paint,
	 * and avoid it checking for item-size and render twice.
	 * If `guessedItemSize` changed more than 33%, will cause restart item size stat.
	 */
	guessedItemSize: number = 0

	/** 
	 * Manage all selected items, exist when `rowSelectable` is true.
	 * If not assign this property, will initialize a new instance.
	 */
	selections: Selections<T> | null = null

	/** If provided, will save and restore the state by this option. */
	stateControl: ((this: this) => TableStateControl | TableStateControl[] | null)
		| TableStateControl[] | TableStateControl | null = null

	/** If true, toggle to grid layout when phone width. */
	gridOnPhone: boolean = false

	/** 
	 * Help to resize column widths when `resizable` is `true`.
	 * Get updated of columns config get changed.
	 * Must get it after update completed.
	 */
	protected columnResizer: ColumnWidthResizer | null = null

	/** Index of which column is resizing. */
	protected resizingColumnIndex: number = -1

	/** Repeat component used. */
	protected repeatRef!: Repeat<T> | PartialRepeat<T> | AsyncLiveRepeat<T>

	/** The start row index when starting row rect selection. */
	protected rectSelectionStartRow: LowerIndexWithin | null = null

	/** The selection results when rect selection started. */
	protected rectStartSelections: T[] | null = null

	/** Prevent selections change when has just completed rect selection. */
	protected preventingLoseSelections: boolean = false

	/** To cache and restore table state. */
	protected stateCacher: TableStateCacher | null = null

	/** Initialize selections if needed. */
	@effect
	protected initSelections() {
		if (this.rowSelectable && !this.selections) {
			this.selections = new Selections()
		}
	}

	/** Cancel selection when have some selections on clicking document. */
	@effect
	protected cancelSelectionOnClick() {
		if (!this.selections) {
			return
		}
		
		let hasSelected = this.selections.hasAnySelected()
		if (hasSelected) {
			DOMEvents.on(this.el, 'click', this.clearSelections, this)
		}
		else {
			DOMEvents.off(this.el, 'click', this.clearSelections, this)
		}
	}

	/** Clear all selections. */
	private clearSelections() {
		if (!this.selections) {
			return
		}

		if (!this.preventingLoseSelections) {
			this.selections.clear()
		}
	}

	/** 
	 * Apply properties to resizer after properties change,
	 * and also update column widths.
	 */
	@effect
	protected applyColumnResizerProperties() {
		this.columnResizer?.update(this.columns, this.minColumnWidth)
	}

	/** Order specified column with specified direction by column name. */
	@effect
	protected applyOrderToStore() {
		let column = this.columns.find((c, index) => this.getColumnName(c, index) === this.orderName)

		if (this.store instanceof RemoteStore) {
			if (this.orderName && this.orderDirection) {
				this.store.orderName = this.orderName
				this.store.orderDirection = this.orderDirection
			}
			else {
				this.store.orderName = null
				this.store.orderDirection = null
			}
		}
		else {
			this.store.setOrder(
				column?.orderBy ?? this.orderName,
				this.orderDirection,
				column?.orderNumeric,
				column?.orderIgnoreCase
			)
		}
	}

	@computed
	protected get currentStateKeyOptionsList(): TableStateControl[] | null {
		if (typeof this.stateControl === 'function') {
			let keyOptions = this.stateControl()
			if (Array.isArray(keyOptions)) {
				return keyOptions
			}
			else {
				return keyOptions ? [keyOptions] : null
			}
		}
		else {
			let keyOptions = this.stateControl
			if (Array.isArray(keyOptions)) {
				return keyOptions
			}
			else {
				return keyOptions ? [keyOptions] : null
			}
		}
	}

	/** Save and restore state after state key options changed. */
	@watch(function() {return this.currentStateKeyOptionsList})
	protected onStateKeyOptionsChanged(newKeyOptionsList: TableStateControl[] | null, oldKeyOptionsList: TableStateControl[] | null | undefined) {
	
		// Save old state.
		if (oldKeyOptionsList) {
			for (let oldKeyOptions of oldKeyOptionsList) {
				this.saveState(oldKeyOptions.key, oldKeyOptions.options)
			}
		}

		// Restore new state.
		if (newKeyOptionsList) {
			for (let newKeyOptions of newKeyOptionsList) {
				let restored = this.restoreState(newKeyOptions.key)
				if (!restored && newKeyOptions.options.visibleIndex === true) {
					this.setStartVisibleIndex(0)
				}
			}
		}
	}

	/** The start index of the first item. */
	get startIndex(): number {
		if (!this.live) {
			return 0
		}

		return (this.repeatRef as PartialRepeat<T>).startIndex
	}

	/** The end slicing index of the live data. */
	get endIndex(): number {
		if (!this.live) {
			return 0
		}

		return (this.repeatRef as PartialRepeat<T>).endIndex
	}

	/** 
	 * Live data, rendering part of all the data.
	 * If uses remote store, live data items may be `null`.
	 */
	get liveData(): (T | null)[] | null {
		if (!this.live) {
			return this.repeatRef.data as T[]
		}

		return (this.repeatRef as PartialRepeat<T>).liveData
	}

	/** Get latest align direction. */
	get alignDirection(): 'start' | 'end' | null {
		if (!this.live) {
			return null
		}

		return (this.repeatRef as PartialRepeat<T>).alignDirection
	}

	protected override onConnected() {
		super.onConnected()

		let stateKeyOptionsList = this.currentStateKeyOptionsList
		if (stateKeyOptionsList && !IN_SSR) {
			for (let keyOptions of stateKeyOptionsList) {
				this.restoreState(keyOptions.key)

				// Note here not setting start visible index
				// because conflict with paging handling.
			}
		}
	}

	protected override onWillDisconnect() {
		super.onWillDisconnect()

		let stateKeyOptionsList = this.currentStateKeyOptionsList
		if (stateKeyOptionsList && !IN_SSR) {
			for (let keyOptions of stateKeyOptionsList) {
				this.saveState(keyOptions.key, keyOptions.options)
			}
		}
	}

	protected override onReady() {
		this.initColumnResizer()
	}

	/** After element size change, update column widths. */
	protected onWidthChange() {
		this.columnResizer?.updateColumnWidths()
	}

	/** Initialize `columnResizer` after ready. */
	protected initColumnResizer() {
		let head = this.el.querySelector('.table-head') as HTMLTableSectionElement
		let columnContainer = this.el.querySelector('.table-columns') as HTMLElement
		let colgroup = this.el.querySelector('.table-table > colgroup') as HTMLTableColElement

		this.columnResizer = new ColumnWidthResizer(
			head,
			columnContainer,
			colgroup,
			'table-resizing-mask',
			() => {
				this.resizingColumnIndex = -1
			}
		)
	}

	protected override render(): TemplateResult {
		let rowCount: number | null = null

		if (this.virtualRows) {
			rowCount = this.store instanceof RemoteStore ? -1 : (this.store.currentData?.length ?? 0) + 1
		}

		return html`
			<template class="table" role="table"
				aria-rowcount=${rowCount}
				:class.grid-on-phone=${this.gridOnPhone}
				:class.table-partial-rows=${this.usePartialRows}
				:watchWidth=${this.onWidthChange}
				@mousedown=${this.onMouseDown}
			>
				${this.renderHead()}
				${this.renderBody()}
			</template>
		`
	}

	/** Whether rows are rendered as a visible subset of the complete table. */
	protected get virtualRows(): boolean {
		return this.live || this.store instanceof RemoteStore
	}

	protected renderHead() {
		return html`
			<div class="table-head" role="rowgroup">
				<div class="table-columns" role="row" aria-rowindex=${this.virtualRows ? 1 : null}>
					${this.renderColumns()}
				</div>
			</div>
		`
	}

	protected renderColumns(): TemplateResult[] {
		return this.columns.map((column, index) => this.renderColumn(column, index))
	}

	protected renderColumn(column: TableColumn, index: number) {
		let orderName = this.getColumnName(column, index)
		let currentInOrder = this.orderName === orderName
		let flexAlign = column.align === 'right' ? 'flex-end' : column.align === 'center' ? 'center' : ''
		let ariaSort = column.orderBy ? 'none' : null

		if (column.orderBy && currentInOrder && this.orderDirection) {
			ariaSort = this.orderDirection === 'asc' ? 'ascending' : 'descending'
		}

		return html`
			<div class="table-column" role="columnheader"
				aria-sort=${ariaSort}
				:class.table-column-ordered=${currentInOrder}
				@click=${(e: MouseEvent) => this.doOrdering(e, index)}
			>
				<div class="table-column-left"
					:style.justify-content=${flexAlign}
				>
					<div class="table-column-title">
						${typeof column.title === 'function'
							? column.title.call(this)
							: column.title}
					</div>

					<lu:if ${column.orderBy}>
						<div class="table-order"
							:class.current=${currentInOrder && this.orderDirection !== null}
						>
							<Icon .code=${this.renderOrderDirectionIcon(orderName!)}
								.width=${15}
								.height=${25}
							/>
						</div>
					</lu:if>
				</div>

				<lu:if ${this.resizable && index < this.columns.length - 1}>
					<div class="table-resizer"
						:class.active=${index === this.resizingColumnIndex}
						@mousedown=${(e: MouseEvent) => this.onResizerMouseDown(e, index)}
					/>
				</lu:if>
			</div>
		`
	}

	/** Render order icon to indicate order direction. */
	protected renderOrderDirectionIcon(orderName: string): string {
		if (orderName === this.orderName) {
			if (this.orderDirection === 'asc') {
				return IconOrderAsc
			}
			else if (this.orderDirection === 'desc') {
				return IconOrderDesc
			}
		}

		return IconOrderDefault
	}

	/** Handle column resizer mouse down event. */
	protected onResizerMouseDown(e: MouseEvent, index: number) {
		if (e.button !== 0) {
			return
		}

		e.preventDefault()
		this.columnResizer!.onStartResize(e, index)
		this.resizingColumnIndex = index
	}

	protected renderBody() {
		return html`
			<div class="table-body">
				${this.renderTable()}
				
				<lu:if ${this.rowSelectable}>
					<RectSelection
						.ignoreSelector=${this.rowRectSelectionIgnoreSelector}
						@select-started=${this.onRectSelectStarted}
						@select-ended=${this.onRectSelectEnded}
						@select-update=${this.onRectSelectUpdate}
					/>
				</lu:if>
			</div>
		`
	}

	protected renderTable() {
		return html`
			<table class="table-table" role="presentation">
				${this.renderColGroups()}
				${this.renderRows()}
			</table>
		`
	}

	protected renderColGroups() {
		return html`
			<colgroup>
				${this.columns.map(column => html`
					<col :style.text-align=${column.align || 'left'} />
				`)}
			</colgroup>
		`
	}

	/** Whether this phone grid shares the surrounding scroll area. */
	protected get usePartialRows(): boolean {
		return this.live
			&& this.gridOnPhone
			&& device.phone
			&& !!this.partialScrollerSelector && !(this.store instanceof RemoteStore)
	}

	protected renderRows() {
		if (this.store instanceof RemoteStore) {
			return html`
				<AsyncLiveRepeat tagName="tbody" role="rowgroup" :ref=${this.repeatRef}
					.reservedPixels=${this.reservedPixels}
					.reservedCount=${this.reservedCount}
					.paging=${this.paging}
					.renderFn=${this.renderRow.bind(this)}
					.scrollerSelector=".table-body"
					.guessedItemSize=${this.guessedItemSize}
					.dataLoader=${(this.store as RemoteStore).dataLoader}
					@freshly-updated=${this.onLiveUpdated}
					@measured=${this.onLiveMeasured}
				/>
			`
		}
		else if (this.usePartialRows) {
			return html`
				<PartialRepeat tagName="tbody" role="rowgroup" :ref=${this.repeatRef}
					.reservedPixels=${this.reservedPixels}
					.reservedCount=${this.reservedCount}
					.renderFn=${(item: T, index: number) => this.renderRow(item, index - this.startIndex)}
					.scrollerSelector=${this.partialScrollerSelector}
					.guessedItemSize=${this.guessedItemSize}
					.data=${this.store.currentData}
					@updated=${this.onLiveUpdated}
					@measured=${this.onLiveMeasured}
				/>
			`
		}
		else if (this.live) {
			return html`
				<LiveRepeat tagName="tbody" role="rowgroup" :ref=${this.repeatRef}
					.reservedPixels=${this.reservedPixels}
					.reservedCount=${this.reservedCount}
					.paging=${this.paging}
					.renderFn=${this.renderRow.bind(this)}
					.scrollerSelector=".table-body"
					.guessedItemSize=${this.guessedItemSize}
					.data=${this.store.currentData}
					@updated=${this.onLiveUpdated}
					@measured=${this.onLiveMeasured}
				/>
			`
		}
		else {
			return html`
				<Repeat tagName="tbody" role="rowgroup" style="display: table-row-group"
					:ref=${this.repeatRef}
					.renderFn=${this.renderRow.bind(this)}
					.data=${this.store.currentData}
					.scrollerSelector=".table-body"
				/>
			`
		}
	}

	/** 
	 * How to render each row.
	 * You may define a new component and overwrite this method
	 * if want to do more customized rendering.
	 */
	protected renderRow(item: T, index: number) {
		return html`
			<tr class="table-row" role="row"
				aria-rowindex=${this.virtualRows ? index + this.startIndex + 2 : null}
				:class.selected=${this.selections?.hasSelected(item)}
				@click=${(e: MouseEvent) => this.onClickRow(item, index, e)}
			>
				${this.renderCells(item, index)}
			</tr>
		`
	}

	/** Render all cells within a row. */
	protected renderCells(item: T, index: number): RenderResult {
		index += this.startIndex
		let cells = this.columns.map(column => this.renderCell(item, index, column))
		return cells
	}

	/** Render each cell within a row. */
	protected renderCell(item: T, index: number, column: TableColumn<T>) {
		let result = column.renderer ? column.renderer(item, index) : '\xa0'
		let editor = column.editor

		return html`
			<td class="table-cell" role="cell"
				:class=${column.className ?? ''}
				:style.text-align=${column.align || ''}
				?:editable=${editor, () => editor!(item, index), {
					onCommit: (value: any, reshow: () => void) => column.onEditorCommit?.(item, value, reshow),
					onCancel: column.onEditorCancel,
				}}
			>
				${result}
			</td>
		`
	}

	/** Triggers `live-updated` event. */
	protected onLiveUpdated(this: Table) {
		this.fire('live-updated')
	}

	/** Triggers `live-measured` event. */
	protected onLiveMeasured(this: Table) {
		this.fire('live-measured')
	}

	/** Do column ordering for column with specified index. */
	protected doOrdering(this: Table, e: MouseEvent, index: number) {

		// Clicked column resizer.
		if ((e.target as HTMLElement).closest('.resizer')) {
			return
		}

		let columns = this.columns
		let column = columns[index]

		// Column is not orderable.
		let canOrder = !!column.orderBy
		if (!canOrder) {
			return
		}

		let direction: 'asc' | 'desc' | null = null
		let descFirst = column.descFirst
		let columnName = this.getColumnName(column, index)

		if (columnName === this.orderName) {
			if (descFirst) {
				direction = this.orderDirection === null ? 'desc' : this.orderDirection === 'desc' ? 'asc' : null
			}
			else {
				direction = this.orderDirection === null ? 'asc' : this.orderDirection === 'asc' ? 'desc' : null
			}
		}
		else {
			direction = descFirst ? 'desc' : 'asc'
		}

		this.orderName = direction === null ? null : columnName
		this.orderDirection = direction

		this.fire('order-change', this.orderName, this.orderDirection)
	}

	protected getColumnName(column: TableColumn, index: number): string {
		return column.name ?? 'column_' + index
	}

	/** Prevent shift text selection. */
	protected onMouseDown(e: MouseEvent) {
		if (this.rowSelectable && e.shiftKey) {
			e.preventDefault()
		}
	}

	protected onClickRow(_item: T, index: number, e: MouseEvent) {
		if (!this.rowSelectable) {
			return
		}
			
		// Prevent clicking container to cause losing selections.
		e.stopPropagation()
		e.preventDefault()

		if (e.type === 'contextmenu') {
			let item = (this.store as Store).currentData?.[index]
			if (!item) {
				return
			}

			if (this.selections!.hasSelected(item)) {
				return
			}

			this.selections!.selectByMouseEvent(index, (this.store as Store).currentData!, e)
		}
		else {
			let items = (this.store as Store).currentData
			if (items) {
				this.selections!.selectByMouseEvent(index, items, e)
			}
		}
	}

	protected onRectSelectStarted(startOffset: DOMPoint, e: MouseEvent) {
		this.rectSelectionStartRow = this.repeatRef.getIndexAtOffset(startOffset.y)

		if (e.ctrlKey || e.shiftKey) {
			this.rectStartSelections = [...this.selections!.getSelected()]
		}
		else {
			this.rectStartSelections = []
		}
	}

	protected onRectSelectEnded() {
		this.rectStartSelections = null
		this.rectSelectionStartRow = null
		this.preventingLoseSelections = true

		sleep(0).then(() => {
			this.preventingLoseSelections = false
		})
	}

	protected onRectSelectUpdate(endOffset: DOMPoint) {
		let startRow = this.rectSelectionStartRow
		let endRow = this.repeatRef.getIndexAtOffset(endOffset.y)
		let currentData = (this.store as Store).currentData

		if (!startRow || !endRow || !currentData) {
			return
		}

		if (startRow > endRow) {
			[startRow, endRow] = [endRow, startRow]
		}

		let [startRowIndex, endRowIndex] = SelectionUtils.getRange(startRow, endRow)
		let items = currentData.slice(startRowIndex, endRowIndex)

		items.push(...this.rectStartSelections!)
		this.selections!.selectOnly(...items)
	}

	/** Check whether item at specified index is rendered. */
	isIndexRendered(index: number): boolean {
		return index >= this.startIndex && index < this.endIndex
	}

	/** Check whether item at specified index is visible. */
	isIndexVisible(index: number, minimumRatio: number = 0): boolean {
		return index >= this.getStartVisibleIndex(minimumRatio)
			&& index <= this.getEndVisibleIndex(minimumRatio)
	}
	
	/** Get the first visible index, or -1 before the row renderer exists. */
	getStartVisibleIndex(minimumRatio: number = 0): number {
		return this.repeatRef?.getStartVisibleIndex(minimumRatio) ?? -1
	}

	/** Get the end visible index, or -1 before the row renderer exists. */
	getEndVisibleIndex(minimumRatio: number = 0): number {
		return this.repeatRef?.getEndVisibleIndex(minimumRatio) ?? -1
	}

	/** 
	 * Set start visible index of rendered items.
	 * The data item of this index will be renderer at the topmost or leftmost of the viewport.
	 */
	setStartVisibleIndex(startIndex: number) {
		if (!this.live) {
			throw new Error(`"setStartVisibleIndex(...)" only works in "live" mode.`)
		}

		// If self never updated, the repeatRef is not exist.
		// Must update immediately because may call this in watcher update.
		if (this.repeatRef) {
			(this.repeatRef as LiveRepeat)?.setStartVisibleIndex(startIndex)
		}
		else {
			this.whenUpdated(() => {
				(this.repeatRef as LiveRepeat)?.setStartVisibleIndex(startIndex)
			})
		}
	}

	/** 
	 * Scroll the closest viewport, make the element at this index to be scrolled to the topmost
	 * or leftmost of the whole scroll viewport.
	 * Returns a promise, be resolved after scroll transition end, by whether scrolled.
	 */
	async scrollIndexToStart(index: number, gap?: number, duration?: number, easing?: PerFrameTransitionEasingName): Promise<boolean> {
		if (!this.repeatRef) {
			await this.untilUpdated()
		}

		return this.repeatRef.scrollIndexToStart(index, gap, duration, easing)
	}

	/** 
	 * Scroll the closest viewport for minimum, make the element at this index to be scrolled into viewport.
	 * Returns a promise, be resolved after scroll transition end, by whether scrolled.
	 */
	async scrollIndexToView(index: number, gap?: number, duration?: number, easing?: PerFrameTransitionEasingName): Promise<boolean> {
		if (!this.repeatRef) {
			await this.untilUpdated()
		}

		return this.repeatRef.scrollIndexToView(index, gap, duration, easing)
	}

	protected ensureStateCacher(): TableStateCacher {
		if (!this.stateCacher) {
			this.stateCacher = new TableStateCacher(this)
		}

		return this.stateCacher
	}

	/** Checks whether have state cached by cache name. */
	hasState(name: string): boolean {
		return this.ensureStateCacher().has(name)
	}

	/** 
	 * Caches table state includes order, filter, startIndex...
	 * Remember the `name` must be unique.
	 */
	saveState(name: string, options: TableStateOptions = {}) {
		this.ensureStateCacher().save(name, options)
	}

	/** 
	 * Restore table state includes order, filter, startIndex by it's cached name.
	 * Returns customized data with `{}` as default value if restored successfully,
	 * or returns `undefined` if have no cache to restore.
	 */
	restoreState(name: string): object | undefined {
		return this.ensureStateCacher().restore(name)
	}

	/** Clear cached state by specified name. */
	clearState(name: string) {
		this.ensureStateCacher().clear(name)
	}
}
