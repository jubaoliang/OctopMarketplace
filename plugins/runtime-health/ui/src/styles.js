/** Page styles. Everything is expressed with the host's `--fn-*` tokens so the
 *  app follows Octop's light/dark theme and palette automatically. */

export const STYLE_ID = "runtime-health-style";

export const CSS = `
.ui-usage-root{flex:1;min-height:0;overflow-y:auto;box-sizing:border-box;padding:0 20px 16px;color:var(--fn-text-primary);background:var(--fn-bg-page);font-family:inherit}
.ui-usage-inner{max-width:1280px;margin:0 auto;padding-top:14px;display:flex;flex-direction:column;gap:10px}
.ui-usage-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px 12px}
.ui-usage-title{margin:0;font-size:20px;font-weight:650;letter-spacing:-.01em;line-height:1.25}
.ui-usage-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ui-usage-seg{display:inline-flex;align-items:center;gap:2px;height:32px;padding:3px;background:var(--fn-bg-secondary);border:1px solid var(--fn-border-subtle);border-radius:9px}
.ui-usage-seg-btn{display:inline-flex;align-items:center;height:24px;padding:0 11px;border:none;border-radius:6px;background:transparent;color:var(--fn-text-secondary);font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background var(--fn-transition-fast),color var(--fn-transition-fast),box-shadow var(--fn-transition-fast)}
.ui-usage-seg-btn:hover{color:var(--fn-text-primary)}
.ui-usage-seg-btn:disabled{opacity:.5;cursor:not-allowed}
.ui-usage-seg-btn-active{background:var(--fn-bg-elevated);color:var(--fn-text-primary);font-weight:600;box-shadow:var(--fn-shadow-xs)}
.ui-usage-select{height:28px;min-width:92px;max-width:150px;padding:0 6px;border-radius:6px;border:1px solid var(--fn-border-subtle);background:var(--fn-bg-secondary);color:var(--fn-text-primary);font-size:12px;font-family:inherit;cursor:pointer}
.ui-usage-select:focus-visible{outline:2px solid var(--fn-border-focus);outline-offset:1px}
.ui-usage-card-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ui-usage-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 13px;border-radius:8px;border:1px solid var(--fn-btn-outline-border);background:var(--fn-btn-outline-bg);color:var(--fn-btn-outline-text);font-size:13px;font-weight:500;cursor:pointer;transition:background var(--fn-transition-fast)}
.ui-usage-btn:hover{background:var(--fn-btn-outline-bg-hover)}
.ui-usage-btn:disabled{opacity:.55;cursor:default}
.ui-usage-icon-btn{width:32px;padding:0}
.ui-usage-scope{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--fn-text-tertiary)}
.ui-usage-link{display:inline-flex;align-items:center;gap:4px;border:none;background:transparent;color:var(--fn-text-link);font-size:12px;font-weight:550;cursor:pointer;padding:3px 0;white-space:nowrap}
.ui-usage-link:hover{text-decoration:underline}
.ui-usage-nav{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 0;background:var(--fn-bg-page)}
.ui-usage-nav-btn{display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:9999px;border:1px solid var(--fn-border-subtle);background:var(--fn-surface);color:var(--fn-text-secondary);font-size:12px;font-weight:550;cursor:pointer;transition:background var(--fn-transition-fast),color var(--fn-transition-fast)}
.ui-usage-nav-btn:hover{background:var(--fn-bg-hover);color:var(--fn-text-primary)}
.ui-usage-nav-btn-active{background:var(--fn-bg-elevated);color:var(--fn-text-primary);border-color:var(--fn-border);font-weight:600;box-shadow:var(--fn-shadow-xs)}
.ui-usage-section{display:flex;flex-direction:column;gap:10px;scroll-margin-top:48px}
.ui-usage-section-head{display:flex;align-items:baseline;gap:10px}
.ui-usage-section-title{font-size:14px;font-weight:650;letter-spacing:.01em;white-space:nowrap;flex-shrink:0}
.ui-usage-note{border:1px solid var(--fn-border);border-radius:var(--fn-card-radius);background:var(--fn-surface);padding:10px 12px;font-size:12px;line-height:1.65;color:var(--fn-text-secondary)}
.ui-usage-note-title{font-weight:600;color:var(--fn-text-primary);margin-bottom:3px}
.ui-usage-note-warn{border-color:var(--fn-color-warning-border)}
.ui-usage-note-list{margin:6px 0 0;padding-left:18px}
.ui-usage-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.ui-usage-kpi{background:var(--fn-surface);border:1px solid var(--fn-card-border-normal);border-radius:var(--fn-card-radius);box-shadow:var(--fn-card-shadow-normal);padding:12px 14px;min-width:0}
.ui-usage-kpi-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ui-usage-kpi-label{font-size:12px;color:var(--fn-text-secondary)}
.ui-usage-kpi-icon{display:flex;color:var(--fn-text-tertiary)}
.ui-usage-kpi-value{margin-top:5px;font-size:23px;font-weight:650;line-height:1.15;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ui-usage-kpi-sub{margin-top:3px;font-size:12px;line-height:1.5;color:var(--fn-text-tertiary);font-variant-numeric:tabular-nums}
.ui-usage-card{background:var(--fn-surface);border:1px solid var(--fn-card-border-normal);border-radius:var(--fn-card-radius);box-shadow:var(--fn-card-shadow-normal);padding:13px 14px;min-width:0;display:flex;flex-direction:column}
.ui-usage-card-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;margin-bottom:9px}
.ui-usage-card-head-text{display:flex;flex-direction:column;gap:3px;min-width:0}
.ui-usage-card-title{font-size:14px;font-weight:600}
.ui-usage-grid-2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.ui-usage-table-wrap{overflow-x:auto}
.ui-usage-scroll-wrap{position:relative;min-width:0}
.ui-usage-scroll{max-height:400px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--fn-border-strong) transparent}
.ui-usage-scroll-fade{position:absolute;left:0;right:0;bottom:0;height:28px;background:linear-gradient(transparent,var(--fn-surface));pointer-events:none}
.ui-usage-scroll::-webkit-scrollbar{width:8px;height:8px}
.ui-usage-scroll::-webkit-scrollbar-thumb{background:var(--fn-border-strong);border-radius:9999px}
.ui-usage-scroll::-webkit-scrollbar-track{background:transparent}
.ui-usage-table-wrap.ui-usage-scroll thead th{position:sticky;top:0;z-index:1;background:var(--fn-surface)}
.ui-usage-table{width:100%;border-collapse:collapse;font-size:13px}
.ui-usage-table th{text-align:left;font-size:12px;font-weight:500;color:var(--fn-text-secondary);padding:6px 10px;border-bottom:1px solid var(--fn-border);white-space:nowrap}
.ui-usage-table th.ui-usage-num{text-align:right}
.ui-usage-table td{padding:7px 10px;border-bottom:1px solid var(--fn-border-secondary);vertical-align:middle}
.ui-usage-table th:first-child,.ui-usage-table td:first-child{padding-left:0}
.ui-usage-table th:last-child,.ui-usage-table td:last-child{padding-right:0}
.ui-usage-table tbody tr:last-child td{border-bottom:none}
.ui-usage-table tbody tr:hover{background:var(--fn-bg-hover)}
.ui-usage-num{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.ui-usage-name{font-weight:550;color:var(--fn-text-primary)}
.ui-usage-sub2{font-size:12px;line-height:1.5;color:var(--fn-text-tertiary);font-variant-numeric:tabular-nums}
.ui-usage-muted{color:var(--fn-text-tertiary)}
.ui-usage-warn{color:var(--fn-color-warning-text)}
.ui-usage-row-click{cursor:pointer}
.ui-usage-row-active{background:var(--fn-row-selected-bg)}
.ui-usage-rank{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;background:var(--fn-bg-secondary);color:var(--fn-text-tertiary);font-size:11px;font-weight:600;flex-shrink:0}
.ui-usage-tools-inline{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
.ui-usage-tool-chip{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:9999px;background:var(--fn-bg-secondary);border:1px solid var(--fn-border-subtle);color:var(--fn-text-secondary);font-size:11px}
.ui-usage-tag{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:6px;background:var(--fn-bg-secondary);border:1px solid var(--fn-border-subtle);color:var(--fn-text-secondary);font-size:11px;white-space:nowrap}
.ui-usage-tag-err{background:var(--fn-agent-state-failed-bg);color:var(--fn-agent-state-failed-fg);border-color:transparent}
.ui-usage-cats{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;padding:6px 8px;border-radius:8px;background:var(--fn-bg-secondary);border:1px solid var(--fn-border-subtle);font-size:12px}
.ui-usage-cats-label{color:var(--fn-text-tertiary);margin-right:2px}
.ui-usage-cats-dim{opacity:.55}
.ui-usage-nowrap{white-space:nowrap}
.ui-usage-share-cell{display:flex;align-items:center;justify-content:flex-end;gap:8px}
.ui-usage-share-cell .ui-usage-bar{flex:1;min-width:48px;max-width:110px}
.ui-usage-badge{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:9999px;font-size:12px;font-weight:550;white-space:nowrap}
.ui-usage-badge-ok{background:var(--fn-agent-state-running-bg);color:var(--fn-agent-state-running-fg)}
.ui-usage-badge-err{background:var(--fn-agent-state-failed-bg);color:var(--fn-agent-state-failed-fg)}
.ui-usage-badge-warn{background:var(--fn-bg-secondary);color:var(--fn-color-warning-text);border:1px solid var(--fn-color-warning-border)}
.ui-usage-badge-info{background:var(--fn-bg-secondary);color:var(--fn-color-info);border:1px solid var(--fn-color-info-border)}
.ui-usage-badge-kind{background:var(--fn-bg-secondary);color:var(--fn-text-secondary);border:1px solid var(--fn-border-subtle)}
.ui-usage-bar{height:6px;border-radius:9999px;background:var(--fn-bg-tertiary);overflow:hidden;min-width:72px}
.ui-usage-bar-fill{height:100%;border-radius:9999px;background:var(--fn-color-brand)}
.ui-usage-stack{display:flex;height:10px;border-radius:9999px;overflow:hidden;background:var(--fn-bg-tertiary)}
.ui-usage-stack-seg{height:100%;min-width:2px;transition:opacity var(--fn-transition-fast)}
.ui-usage-stack-seg:hover{opacity:.78}
.ui-usage-seg-done{background:var(--fn-color-success)}
.ui-usage-seg-failed{background:var(--fn-color-danger)}
.ui-usage-seg-aborted{background:var(--fn-color-warning)}
.ui-usage-seg-limit{background:var(--fn-color-info)}
.ui-usage-seg-unfinished{background:var(--fn-text-tertiary)}
.ui-usage-seg-model{background:var(--fn-color-brand)}
.ui-usage-seg-tool{background:var(--fn-color-info)}
.ui-usage-seg-other{background:var(--fn-text-quaternary)}
.ui-usage-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px}
.ui-usage-legend-item{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--fn-text-secondary)}
.ui-usage-legend-item-zero{opacity:.45}
.ui-usage-dot{width:8px;height:8px;border-radius:2px;flex-shrink:0}
.ui-usage-legend-count{font-variant-numeric:tabular-nums;font-weight:600;color:var(--fn-text-primary)}
.ui-usage-bars{display:flex;align-items:flex-end;gap:6px;height:124px;padding-top:12px}
.ui-usage-bars-tall{height:156px}
.ui-usage-bar-col{position:relative;flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;min-width:0;outline:none;cursor:default}
.ui-usage-bar-track{flex:1;width:100%;min-height:0;display:flex;align-items:flex-end;justify-content:center}
.ui-usage-bar-mark{width:100%;max-width:30px;min-height:2px;background:var(--fn-color-brand);border-radius:4px 4px 0 0;transition:opacity var(--fn-transition-fast)}
.ui-usage-bar-col:hover .ui-usage-bar-mark,.ui-usage-bar-col:focus-visible .ui-usage-bar-mark{opacity:.78}
.ui-usage-bar-count{font-size:10px;color:var(--fn-text-tertiary);font-variant-numeric:tabular-nums;margin-bottom:3px;white-space:nowrap}
.ui-usage-bar-labels{display:flex;gap:6px;margin-top:6px}
.ui-usage-bar-label{flex:1;text-align:center;font-size:10px;color:var(--fn-text-tertiary);white-space:nowrap;font-variant-numeric:tabular-nums}
.ui-usage-tooltip{position:absolute;z-index:3;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);min-width:120px;padding:7px 9px;border-radius:8px;background:var(--fn-bg-elevated);border:1px solid var(--fn-border);box-shadow:var(--fn-shadow-md);pointer-events:none;font-size:12px;line-height:1.5;white-space:nowrap}
.ui-usage-tooltip-value{font-weight:600;font-variant-numeric:tabular-nums}
.ui-usage-chain{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ui-usage-chain-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px solid var(--fn-border-secondary);font-size:13px}
.ui-usage-chain-row:last-child{border-bottom:none}
.ui-usage-arrow{color:var(--fn-text-tertiary);font-size:12px}
.ui-usage-list{margin:0;padding:0;list-style:none}
.ui-usage-list-row{display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid var(--fn-border-secondary);font-size:13px;min-width:0;flex-wrap:wrap;row-gap:4px}
.ui-usage-list-row:last-child{border-bottom:none}
.ui-usage-turn-row{display:grid;grid-template-columns:72px minmax(0,96px) minmax(72px,1fr) minmax(0,60px) 48px minmax(0,76px) 44px;align-items:center;gap:5px;padding:5px 0;border-bottom:1px solid var(--fn-border-secondary);font-size:13px;min-width:0}
.ui-usage-turn-row:last-child{border-bottom:none}
.ui-usage-turn-time{font-family:var(--fn-font-mono);font-size:11px;color:var(--fn-text-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}
.ui-usage-turn-badge{display:flex;align-items:center;min-width:0;overflow:hidden}
.ui-usage-turn-reason{font-size:12px;color:var(--fn-text-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ui-usage-turn-expert{font-size:12px;color:var(--fn-text-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ui-usage-turn-dur{font-size:12px;color:var(--fn-text-secondary);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.ui-usage-turn-tags{display:flex;gap:4px;flex-wrap:wrap;min-width:0}
.ui-usage-turn-link{display:flex;justify-content:flex-end}
.ui-usage-slow-row{display:grid;grid-template-columns:24px 86px minmax(0,1fr) 64px 52px;align-items:center;gap:6px;padding:5px 0;border-bottom:1px solid var(--fn-border-secondary);font-size:13px;min-width:0}
.ui-usage-slow-row:last-child{border-bottom:none}
.ui-usage-slow-expert{font-size:12px;color:var(--fn-text-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ui-usage-recent-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px;padding:5px 2px;border-bottom:1px solid var(--fn-border-secondary);font-size:13px;min-width:0}
.ui-usage-recent-row:last-child{border-bottom:none}
.ui-usage-recent-main{display:flex;align-items:center;flex-wrap:wrap;gap:6px;row-gap:3px;min-width:0}
.ui-usage-recent-detail{display:contents}
.ui-usage-recent-status{display:contents}
.ui-usage-recent-row > .ui-usage-link{margin-left:auto;flex-shrink:0}
.ui-usage-recent-main .ui-usage-recent-name{min-width:0;flex:0 1 auto}
.ui-usage-recent-main .ui-usage-recent-meta{flex:0 1 auto;min-width:0}
.ui-usage-recent-main .ui-usage-badge,.ui-usage-recent-main .ui-usage-tag,.ui-usage-recent-main .ui-usage-recent-time,.ui-usage-recent-main .ui-usage-recent-dur{flex-shrink:0}
.ui-usage-recent-main .ui-usage-err-text{flex:1;min-width:0}
.ui-usage-recent-time{font-family:var(--fn-font-mono);font-size:11px;color:var(--fn-text-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}
.ui-usage-recent-name{font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:80px;max-width:180px}
.ui-usage-recent-meta{font-size:12px;color:var(--fn-text-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160px}
.ui-usage-recent-dur{font-size:12px;color:var(--fn-text-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.ui-usage-err-text{flex:1;min-width:0;color:var(--fn-text-danger);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ui-usage-empty{flex:1;display:flex;flex-direction:column;justify-content:center;border:1px dashed var(--fn-border-strong);border-radius:var(--fn-card-radius);padding:18px 16px;text-align:center;color:var(--fn-text-secondary);font-size:13px;line-height:1.7}
.ui-usage-empty-title{font-weight:600;color:var(--fn-text-primary);margin-bottom:4px}
.ui-usage-loading{display:flex;align-items:center;justify-content:center;gap:10px;padding:72px 0;color:var(--fn-text-secondary);font-size:13px}
.ui-usage-spin{width:18px;height:18px;border-radius:50%;border:2px solid var(--fn-border);border-top-color:var(--fn-text-secondary);animation:ui-usage-rot .8s linear infinite}
@keyframes ui-usage-rot{to{transform:rotate(360deg)}}
.ui-usage-divider{height:1px;background:var(--fn-border-secondary);margin:10px 0}
.ui-usage-inline-stats{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--fn-text-secondary);font-variant-numeric:tabular-nums}
.ui-usage-inline-stats b{font-weight:600;color:var(--fn-text-primary)}
@media (min-width:1180px){.ui-usage-kpis{grid-template-columns:repeat(6,minmax(0,1fr))}.ui-usage-kpi{padding:12px 14px}.ui-usage-kpi-value{font-size:22px}.ui-usage-kpi-sub{font-size:11.5px}}
@media (max-width:1050px){.ui-usage-grid-2{grid-template-columns:1fr}}
@media (max-width:767px){
  .ui-usage-root{padding:0 12px 16px}
  .ui-usage-inner{gap:8px;padding-top:12px}
  .ui-usage-kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .ui-usage-card{padding:12px 12px}
  .ui-usage-head-actions{width:100%}
  .ui-usage-recent-meta{display:none}
  .ui-usage-bars{height:100px;gap:3px}
  .ui-usage-bars-tall{height:140px}
  .ui-usage-scroll{max-height:320px}
  .ui-usage-recent-row{gap:4px}
  .ui-usage-recent-main{gap:4px}
  .ui-usage-recent-main .ui-usage-recent-name{flex:1 1 0;min-width:0;max-width:none}
  .ui-usage-recent-status{display:inline-flex;align-items:center;gap:4px;flex-shrink:0}
  .ui-usage-recent-detail{display:flex;align-items:center;gap:4px;flex:1 1 100%;min-width:0}
  .ui-usage-bar-labels{gap:3px}
  .ui-usage-bar-label-minor{display:none}
  .ui-usage-kpi-value{font-size:22px}
  .ui-usage-link{min-height:32px;padding:6px 0}
  .ui-usage-turn-row{grid-template-columns:auto auto 1fr auto;grid-template-areas:"time badge dur link" "reason reason reason reason" "tags tags tags tags";row-gap:4px}
  .ui-usage-turn-time{grid-area:time}
  .ui-usage-turn-badge{grid-area:badge}
  .ui-usage-turn-dur{grid-area:dur}
  .ui-usage-turn-link{grid-area:link}
  .ui-usage-turn-reason{grid-area:reason;white-space:normal;overflow:visible}
  .ui-usage-turn-tags{grid-area:tags}
  .ui-usage-turn-tags:empty{display:none}
  .ui-usage-turn-expert{display:none}
  .ui-usage-slow-row{grid-template-columns:24px auto 1fr auto;grid-template-areas:"rank time dur link"}
  .ui-usage-slow-row .ui-usage-rank{grid-area:rank}
  .ui-usage-slow-expert{display:none}
}
@media (max-width:640px){
  .ui-usage-table-wrap{overflow-x:visible}
  .ui-usage-table-cards{display:block}
  .ui-usage-table-cards thead{display:none}
  .ui-usage-table-cards tbody{display:block}
  .ui-usage-table-cards tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 10px;padding:9px 0;border-bottom:1px solid var(--fn-border-secondary)}
  .ui-usage-table-cards tbody tr:last-child{border-bottom:none}
  .ui-usage-table-cards tbody tr:hover{background:transparent}
  .ui-usage-table-cards td{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:0;border:none;min-width:0;text-align:left;white-space:normal}
  .ui-usage-table-cards td::before{content:attr(data-label);color:var(--fn-text-tertiary);font-size:11px;white-space:nowrap;flex-shrink:0}
  .ui-usage-table-cards td:first-child{grid-column:1/-1;display:block}
  .ui-usage-table-cards td:first-child::before{content:none}
  .ui-usage-table-cards td[data-span="full"]{grid-column:1/-1}
  .ui-usage-table-cards td[data-nolabel]::before{content:none}
  .ui-usage-table-cards td[data-nolabel]{justify-content:flex-end}
  .ui-usage-table-cards .ui-usage-share-cell{flex:1;justify-content:flex-end}
  .ui-usage-table-cards .ui-usage-share-cell .ui-usage-bar{min-width:32px}
  .ui-usage-table-cards .ui-usage-tools-inline{margin-top:0;justify-content:flex-end}
}
`;

export function ensureStyle() {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = CSS;
  document.head.appendChild(el);
}
