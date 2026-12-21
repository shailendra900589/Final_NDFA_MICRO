import { displayMessage, outcome } from '../../api/displayMessage';
import './MandateQueue.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../api/client';
import StatusAlert from '../../components/StatusAlert';

function getTodayIsoIst() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(new Date());
}

const TITLES = {
  notify: 'PREDEBIT NOTIFICATION',
  execute: 'MANDATE PREDEBIT EXECUTION',
  retry: 'RETRY PREDEBIT EXECUTION',
};

const PANEL_TITLES = {
  notify: 'MANDATES PREDEBIT NOTIFICATION',
  execute: 'MANDATE EXECUTION',
  retry: 'MANDATES RETRY PREDEBIT EXECUTION',
};

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isoToDdMmmYyyy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return String(iso || '');
  const idx = Number(m[2]) - 1;
  return idx >= 0 && idx < 12 ? `${m[3]}-${MONTHS_SHORT[idx]}-${m[1]}` : String(iso);
}

function toInputDateIso(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  let m = /^(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{4})$/.exec(s);
  if (m) {
    const idx = MONTHS_SHORT.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
    if (idx >= 0) return `${m[3]}-${String(idx + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

function formatSentShort(val) {
  const s = String(val || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(s);
  if (m) return `${isoToDdMmmYyyy(`${m[1]}-${m[2]}-${m[3]}`)} ${m[4]}`;
  return s || '-';
}

const STATUS_BADGES = {
  success: { bg: '#dcfce7', color: '#166534' },
  failed: { bg: '#fee2e2', color: '#991b1b' },
  initiated: { bg: '#dbeafe', color: '#1e40af' },
  pending: { bg: '#fef3c7', color: '#92400e' },
};

const CHUNK_SIZE = 25;



function ResultCard({ row }) {
  const state = outcome(row);
  const [label, color] = {
    success: ['Success', '#087453'], failed: ['Failed', '#b42318'],
    skipped: ['Skipped', '#984215'], pending: ['Pending', '#925900'],
  }[state];
  const fields = [
    ['Mandate ID', row.mandateId], ['Sequence', row.sequenceNumber],
    ['Previous sequence', row.retriedFromSeq], ['Execution date', row.executionDate],
    ['Reference', row.id], ['Transaction ID', row.txnId], ['RRN', row.rrn],
    ['Receipt', row.recovery?.receiptNo], ['Voucher', row.recovery?.voucherNo],
    ['Amount', row.recovery?.amount != null ? 'â‚¹' + row.recovery.amount : ''],
  ];
  const note = displayMessage(row.reasonDesc) || displayMessage(row.message) ||
    (state === 'pending' ? 'Awaiting confirmation. Check status before retrying.' :
      state === 'failed' || state === 'skipped' ? 'No reason was provided.' : '');
  return (
    <article style={{background:'#fff',color:'#193653',borderLeft:'4px solid '+color,borderRadius:7,padding:'10px 14px',marginTop:8,overflowWrap:'anywhere'}}>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <strong style={{background:color,color:'white',padding:'3px 10px',borderRadius:12}}>{label}</strong>
        <strong>{row.loanId}</strong>
      </div>
      <div style={{display:'flex',flexWrap:'wrap',gap:'4px 20px',marginTop:6}}>
        {fields.map(([name,value]) => value != null && value !== '' && displayMessage(String(value)) ?
          <span key={name}><span style={{color:'#53687d'}}>{name}</span> <b>{String(value)}</b></span> : null)}
      </div>
      {note && <div style={{marginTop:5,color}}>{note}</div>}
    </article>
  );
}

export default function PredebitPage({ mode = 'notify' }) {
  const [filters, setFilters] = useState({
    branches: [],
    loans: [],
    frequencies: ['All'],
    bankHeads: [],
    defaultBankAccountCode: '140',
    setuMode: 'test',
    isLiveProduction: false,
  });
  const [branchId, setBranchId] = useState('All');
  const [loanId, setLoanId] = useState('All');
  const [frequency, setFrequency] = useState('All');
  const [rowLimit, setRowLimit] = useState('1000');
  const [uniquePerLoan, setUniquePerLoan] = useState(false);
  const [includeInitiated, setIncludeInitiated] = useState(mode !== 'notify');
  const [includeTodayProcessed, setIncludeTodayProcessed] = useState(mode !== 'notify');
  const [trackedEntryIds, setTrackedEntryIds] = useState([]);
  const [notifyView, setNotifyView] = useState('mandates');
  const [notifStatusFilter, setNotifStatusFilter] = useState('All');
  const [execStatusFilter, setExecStatusFilter] = useState('All');
  const [dueFilter, setDueFilter] = useState('All');
  const [notifLogExecDate, setNotifLogExecDate] = useState('');
  const [notifSentDate, setNotifSentDate] = useState('');
  const [executionDateFilter, setExecutionDateFilter] = useState('');
  const [activityDateBasis, setActivityDateBasis] = useState('scheduled');
  const [notifyExecDate, setNotifyExecDate] = useState('');
  const [notifLogRows, setNotifLogRows] = useState([]);
  const [notifLogSummary, setNotifLogSummary] = useState({ total: 0, success: 0, failed: 0, pending: 0, others: 0 });
  const [searchText, setSearchText] = useState('');
  const [bankAccountCode, setBankAccountCode] = useState('');
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState({});
  const [dateOverrides, setDateOverrides] = useState({});
  const [seqOverrides, setSeqOverrides] = useState({});
  const [lastResults, setLastResults] = useState([]);
  const [resultFilter, setResultFilter] = useState('all');
  const [showAllResults, setShowAllResults] = useState(false);
  const [progress, setProgress] = useState(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [warnMsg, setWarnMsg] = useState('');
  const [err, setErr] = useState('');
  const lastTodayIsoRef = useRef(getTodayIsoIst());

  async function init(defIncInit = mode !== 'notify', defIncToday = mode !== 'notify') {
    try {
      const f = await apiFetch('/api/mandates/predebit/filters');
      setFilters(f);
      const bId = f.selectedBranchId || 'All';
      setBranchId(bId);
      setBankAccountCode(String(f.defaultBankAccountCode || f.bankHeads?.[0]?.account_code || ''));
      const defTodayDate = f.todayIso || getTodayIsoIst();
      lastTodayIsoRef.current = defTodayDate;
      const defTomDate = f.earliestNotificationDate || f.tomorrowIso || '';
      if (mode === 'notify') {
        setNotifSentDate(defTodayDate);
        setNotifyExecDate(defTomDate);
        await Promise.all([
          loadGrid(bId, 'All', 'All', '1000', false, defIncInit, defIncToday, [], null, {
            notifStatus: 'All',
            execDate: defTomDate,
            dueFilter: 'All',
          }),
          loadNotifLog(bId, 'All', 'All', '1000', defTodayDate, 'All'),
        ]);
      } else {
        await loadGrid(bId, 'All', 'All', '1000', false, defIncInit, defIncToday, [], null, {
          execStatus: 'All',
        });
      }
    } catch (e) {
      setErr(e.message);
    }
  }

  async function loadNotifLog(
    bId = branchId,
    lId = loanId,
    freq = frequency,
    lim = rowLimit,
    sDate = notifSentDate,
    nStatus = notifStatusFilter,
    scheduledDate = notifLogExecDate
  ) {
    if (mode !== 'notify') return;
    try {
      const qs = new URLSearchParams({
        branchId: bId,
        loanId: lId,
        frequency: freq,
        limit: lim,
        sentDate: sDate || 'All',
        notifStatus: nStatus || 'All',
        execDate: scheduledDate,
      });
      const res = await apiFetch(`/api/mandates/predebit/notification-log?${qs}`);
      setNotifLogRows(res.items || []);
      setNotifLogSummary(res.summary || { total: 0, success: 0, failed: 0, pending: 0, others: 0 });
    } catch (e) {
      setErr(e.message);
    }
  }

  async function loadGrid(
    bId = branchId,
    lId = loanId,
    freq = frequency,
    lim = rowLimit,
    uniq = uniquePerLoan,
    incInit = includeInitiated,
    incToday = includeTodayProcessed,
    entryIds = trackedEntryIds,
    preserveKeys = null,
    notifyOpts = {}
  ) {
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams({
        mode,
        branchId: bId,
        loanId: lId,
        frequency: freq,
        limit: lim,
        uniquePerLoan: String(Boolean(uniq)),
        includeInitiated: String(Boolean(incInit)),
        includeTodayProcessed: String(Boolean(incToday)),
      });
      if (mode === 'notify') {
        qs.set('notifStatus', notifyOpts.notifStatus ?? notifStatusFilter ?? 'All');
        qs.set('dueFilter', notifyOpts.dueFilter ?? dueFilter ?? 'All');
        const exD = notifyOpts.execDate ?? notifyExecDate;
        if (exD) qs.set('execDate', exD);
      } else {
        qs.set('execStatus', notifyOpts.execStatus ?? execStatusFilter ?? 'All');
        const selectedDate = notifyOpts.execDate ?? executionDateFilter;
        if (selectedDate) {
          qs.set('execDate', selectedDate);
          if (mode === 'execute') qs.set('activityDateBasis', notifyOpts.activityDateBasis ?? activityDateBasis);
        }
      }
      if (Array.isArray(entryIds) && entryIds.length) {
        qs.set('includeEntryIds', entryIds.join(','));
      }
      const res = await apiFetch(`/api/mandates/predebit/list?${qs}`);
      const nextRows = res.items || [];
      setRows(nextRows);
      if (preserveKeys instanceof Set) {
        const nextSel = {};
        nextRows.forEach((r) => {
          const rk = mode === 'notify'
            ? `notify_${r.LoanId}_${r.subscription_id || ''}`
            : `${r.LoanId}_${r.EntryId || r.sequenceNumber}`;
          const done = mode === 'notify'
            ? (Boolean(r.sentToday) || String(r.lastNotifStatus || '').toLowerCase() === 'success')
            : String(r.ExecutionStatus || '').toLowerCase() === 'success';
          if (preserveKeys.has(rk) && !done) {
            nextSel[rk] = true;
          }
        });
        setSelected(nextSel);
      } else {
        setSelected({});
      }
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const defInc = mode !== 'notify';
    const defToday = mode !== 'notify';
    setRows([]);
    setNotifLogRows([]);
    setNotifLogSummary({ total: 0, success: 0, failed: 0, pending: 0, others: 0 });
    setLastResults([]);
    setResultFilter('all');
    setShowAllResults(false);
    setProgress(null);
    setMsg('');
    setWarnMsg('');
    setErr('');
    setSearchText('');
    setNotifyView('mandates');
    setNotifStatusFilter('All');
    setExecStatusFilter('All');
    setDueFilter('All');
    setNotifSentDate('');
    setNotifyExecDate('');
    setDateOverrides({});
    setSeqOverrides({});
    setTrackedEntryIds([]);
    setRowLimit('1000');
    setUniquePerLoan(false);
    setIncludeInitiated(defInc);
    setIncludeTodayProcessed(defToday);
    init(defInc, defToday);
  }, [mode]);

  // Automatically roll over today/next-date filters & grid when IST midnight crosses
  useEffect(() => {
    const checkDateRollover = () => {
      const curToday = getTodayIsoIst();
      if (lastTodayIsoRef.current && lastTodayIsoRef.current !== curToday) {
        lastTodayIsoRef.current = curToday;
        setDateOverrides({});
        const defInc = mode !== 'notify';
        const defToday = mode !== 'notify';
        init(defInc, defToday);
      }
    };
    const timer = setInterval(checkDateRollover, 30000);
    window.addEventListener('focus', checkDateRollover);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', checkDateRollover);
    };
  }, [mode]);

  const activeSourceRows = (mode === 'notify' && notifyView === 'log') ? notifLogRows : rows;

  const visibleRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return activeSourceRows.filter((r) => {
      if (!q) return true;
      return (
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.Member_id || '').toLowerCase().includes(q) ||
        String(r.LoanId || '').toLowerCase().includes(q) ||
        String(r.subscription_id || '').toLowerCase().includes(q) ||
        String(r.umn || '').toLowerCase().includes(q) ||
        String(r.lastNotifId || r.notifId || '').toLowerCase().includes(q)
      );
    });
  }, [activeSourceRows, searchText]);

  const rowKey = (r) => {
    if (mode === 'notify') {
      return notifyView === 'log'
        ? `nlog_${r.EntryId}`
        : `notify_${r.LoanId}_${r.subscription_id || ''}`;
    }
    return `${r.LoanId}_${r.EntryId || `${r.subscription_id}_${r.sequenceNumber}`}`;
  };

  const retryFailed = mode === 'retry' || (mode === 'execute' && execStatusFilter === 'failed');
  function canExecuteToday(row) {
    const executionStatus = String(row.ExecutionStatus || 'pending').toLowerCase();
    const expectedStatus = retryFailed ? 'failed' : 'pending';
    return Boolean(row.EntryId) && !row.isWaiting24h && !row.readOnlyActivity && executionStatus === expectedStatus &&
      !row.isFutureExecDate && !row.isExpiredMandate && !row.isSuperseded &&
      (!filters.isLiveProduction || row.execDueReady !== false);
  }

  function selectReadyExecutions() {
    setSelected(Object.fromEntries(visibleRows.filter(canExecuteToday).map((row) => [rowKey(row), true])));
  }

  function isSelectableRow(r) {
    if (mode === 'notify' && notifyView === 'mandates') {
      if (r.sequenceReconciliationRequired || (dueFilter !== 'future' && r.readyForNotify === false)) return false;
      if (r.sentToday) return false;
    }
    if (mode !== 'notify') {
      if (r.readOnlyActivity || r.isFutureExecDate || r.isWaiting24h || r.isExpiredMandate || r.isSuperseded) return false;
      if (String(r.ExecutionStatus || '').toLowerCase() === 'success') return false;
    }
    return true;
  }

  function toggleAll(checked) {
    const next = {};
    if (checked) {
      visibleRows.forEach((r) => {
        if (!isSelectableRow(r)) return;
        next[rowKey(r)] = true;
      });
    }
    setSelected(next);
  }

  function selectInitiatedRows() {
    const next = {};
    visibleRows.forEach((r) => {
      if (String(r.ExecutionStatus || '').toLowerCase() === 'initiated') {
        next[rowKey(r)] = true;
      }
    });
    setSelected(next);
  }

  function selectPendingInLog() {
    const next = {};
    visibleRows.forEach((r) => {
      if (['pending', 'initiated'].includes(String(r.status || r.lastNotifStatus || '').toLowerCase())) {
        next[rowKey(r)] = true;
      }
    });
    setSelected(next);
  }

  function mapRowForAction(r, isRefreshNotif) {
    const k = rowKey(r);
    if (isRefreshNotif) {
      return {
        ...r,
        loanId: r.LoanId,
        entryId: r.lastNotifEntryId || r.EntryId || null,
        lastNotifEntryId: r.lastNotifEntryId || r.EntryId || null,
        lastNotifSeq: r.lastNotifSeq || (r.EntryId ? r.sequenceNumber : null),
        subscriptionId: r.subscription_id,
      };
    }
    return {
      ...r,
      loanId: r.LoanId,
      entryId: r.EntryId,
      subscriptionId: r.subscription_id,
      amount: r.EmiAmount,
      sequenceNumber: seqOverrides[k] ?? r.sequenceNumber,
      paidDate: dateOverrides[k] ?? (mode === 'notify' && notifyView === 'mandates' && notifyExecDate ? isoToDdMmmYyyy(notifyExecDate) : r.NotificationDate),
    };
  }

  function getCheckedRows(actionUrl = '') {
    const isRefreshNotif = actionUrl.includes('refresh-notification-status');
    return visibleRows
      .filter((r) => selected[rowKey(r)])
      .map((r) => mapRowForAction(r, isRefreshNotif));
  }

  async function handleAction(url, extraBody = {}, { requireSelection = true, allowChunking = true } = {}) {
    const isRefreshNotif = url.includes('refresh-notification-status');
    let items = getCheckedRows(url);
    if (url.endsWith('/predebit/execute')) {
      const chosen = visibleRows.filter(row => selected[rowKey(row)]);
      const ready = chosen.filter(canExecuteToday);
      if (!ready.length) {
        setErr(chosen.some(row => row.isWaiting24h)
          ? 'Wait for the 24-hour notification period to finish.'
          : retryFailed ? 'Select an eligible failed execution in the scheduled queue.'
          : 'Select a due pending execution. To retry a failed debit, choose Failed under Execution Status.');
        return;
      }
      items = ready.map(row => mapRowForAction(row, false));
      if (retryFailed) {
        const bank = filters.bankHeads?.find(h => String(h.account_code) === String(bankAccountCode));
        if (!bank) { setErr('Select a collection bank before retrying.'); return; }
        const target = ready.length === 1 ? ready[0].LoanId + ' (INR ' + ready[0].EmiAmount + ')' : ready.length + ' failed debits';
        if (!window.confirm('Retry ' + target + ' via ' + bank.account_name + '? This may debit customer accounts.')) return;
      }
    }
    if (!items.length && isRefreshNotif && mode === 'notify') {
      const autoPending = visibleRows
        .filter((r) => {
          const st = String((notifyView === 'log' ? r.status : r.lastNotifStatus) || '').toLowerCase();
          return ['pending', 'initiated'].includes(st) && Boolean(r.lastNotifEntryId || r.EntryId);
        })
        .map((r) => mapRowForAction(r, true));
      if (autoPending.length) {
        items = autoPending;
      } else {
        setErr('No pending notification rows found in current list (or select rows manually).');
        return;
      }
    }
    if (requireSelection && !items.length) {
      setErr('Select atleast one record from list then try again');
      return;
    }
    setLoading(true);
    setMsg('');
    setWarnMsg('');
    setErr('');
    setLastResults([]);
    setResultFilter('all');
    setShowAllResults(false);
    try {
      const touchedEntryIds = items.map((r) => r.EntryId).filter(Boolean);
      const nextTracked = Array.from(new Set([...trackedEntryIds, ...touchedEntryIds]));
      if (touchedEntryIds.length) setTrackedEntryIds(nextTracked);

      let finalResults = [];
      const total = items.length;
      const summarizeOutcome = (baseMessage, rList, chunkErrors = []) => {
        if (rList.length) {
          const counts = { success: 0, pending: 0, failed: 0, skipped: 0 };
          rList.forEach((result) => { counts[outcome(result)] += 1; });
          const headline = mode !== 'notify' ? 'Execution report' : isRefreshNotif ? 'Notification status checked' : 'Notification requests processed';
          const summary = `${headline} Â· Confirmed: ${counts.success} Â· Awaiting result: ${counts.pending} Â· Failed: ${counts.failed} Â· Rejected/skipped: ${counts.skipped}`;
          if (counts.failed + counts.skipped === rList.length) setErr(`${summary}. ${rList[0].message || ''}`);
          else if (chunkErrors.length || counts.pending || counts.failed || counts.skipped) setWarnMsg(summary);
          else setMsg(summary);
          if (chunkErrors.length) setErr(chunkErrors.join(' | '));
          return;
        }
        if (chunkErrors.length) setErr(chunkErrors.join(' | '));
        else setWarnMsg(baseMessage || 'No results returned.');
      };

      if (!allowChunking || total <= CHUNK_SIZE) {
        const res = await apiFetch(url, { method: 'POST', body: JSON.stringify({ items, ...extraBody }) });
        const rList = res.results || [];
        finalResults = rList;
        setLastResults(rList);
        summarizeOutcome(res.message || 'Operation completed.', rList);
      } else {
        // Chunk large 450+ batches (25 rows per request) cleanly and isolate per-chunk errors so remaining chunks still complete
        const totalChunks = Math.ceil(total / CHUNK_SIZE);
        const allResults = [];
        const chunkErrors = [];
        let lastMessage = 'Batch completed';
        for (let idx = 0; idx < totalChunks; idx += 1) {
          const chunk = items.slice(idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
          setProgress({
            chunk: idx + 1,
            totalChunks,
            processed: Math.min(total, idx * CHUNK_SIZE),
            total,
          });
          try {
            const res = await apiFetch(url, {
              method: 'POST',
              body: JSON.stringify({ items: chunk, ...extraBody }),
            });
            lastMessage = res.message || lastMessage;
            if (Array.isArray(res.results)) allResults.push(...res.results);
          } catch (chunkErr) {
            chunkErrors.push(`Chunk ${idx + 1}/${totalChunks}: ${chunkErr.message}`);
            chunk.forEach((c) => {
              allResults.push({
                loanId: c.loanId || c.LoanId,
                mandateId: c.subscriptionId || c.subscription_id || '',
                entryId: c.entryId || c.EntryId || null,
                sequenceNumber: c.sequenceNumber || null,
                ok: false,
                message: chunkErr.message,
              });
            });
          }
        }
        setProgress({ chunk: totalChunks, totalChunks, processed: total, total });
        finalResults = allResults;
        setLastResults(allResults);
        summarizeOutcome(lastMessage, allResults, chunkErrors);
      }
      const nextSelKeys = new Set(
        items
          .filter((it) => {
            const matched = finalResults.find((r) => (r.entryId && (it.EntryId || it.lastNotifEntryId) && Number(r.entryId) === Number(it.EntryId || it.lastNotifEntryId)) || r.loanId === it.LoanId);
            return !(matched?.ok && String(matched.status || '').toLowerCase() === 'success');
          })
          .map((it) => rowKey(it))
      );
      if (mode === 'notify') {
        await Promise.all([
          loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, nextTracked, notifyView === 'mandates' ? nextSelKeys : null),
          loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, notifStatusFilter),
        ]);
      } else {
        await loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, nextTracked, nextSelKeys);
      }
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  const checkedCount = useMemo(
    () => visibleRows.filter((r) => selected[rowKey(r)]).length,
    [visibleRows, selected]
  );

  const initiatedCount = useMemo(
    () => visibleRows.filter((r) => String(r.ExecutionStatus || '').toLowerCase() === 'initiated').length,
    [visibleRows]
  );

  const readyExecCount = useMemo(
    () => visibleRows.filter(canExecuteToday).length,
    [visibleRows, mode, filters.isLiveProduction, retryFailed]
  );

  const wait24Count = useMemo(
    () => visibleRows.filter((r) => mode !== 'notify' && !r.readOnlyActivity && r.isWaiting24h && String(r.ExecutionStatus || 'pending').toLowerCase() === (retryFailed ? 'failed' : 'pending')).length,
    [visibleRows, mode, retryFailed]
  );

  const isTestMode = !filters.isLiveProduction;
  const compactMandateList = mode === 'notify' && notifyView === 'mandates';

  const [showOptions, setShowOptions] = useState(false);
  const executionPage = mode === 'execute';
  const compactExecution = executionPage && !showOptions;
  const compactTable = compactMandateList || compactExecution;
  const statusTotals = useMemo(() => {
    const counts = { success: 0, pending: 0, failed: 0, initiated: 0 };
    if (executionPage || compactMandateList) {
      for (const row of visibleRows) {
        const status = String((compactMandateList ? row.lastNotifStatus : row.ExecutionStatus) || 'pending').toLowerCase();
        if (Object.hasOwn(counts, status)) counts[status]++;
      }
    }
    return counts;
  }, [visibleRows, executionPage, compactMandateList]);
  const rowLimitField = (
    <div className="col-md-1 form-group" style={{ marginBottom: 8 }}>
      <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>SHOW ROWS</label>
      <select
        className="form-control input-sm"
        value={rowLimit}
        onChange={(e) => {
          const v = e.target.value;
          setRowLimit(v);
          loadGrid(branchId, loanId, frequency, v, uniquePerLoan);
          loadNotifLog(branchId, loanId, frequency, v, notifSentDate, notifStatusFilter);
        }}
      >
        <option value="500">500</option>
        <option value="1000">1000</option>
        <option value="2000">2000</option>
        <option value="all">All</option>
      </select>
    </div>
  );
  const bankField = (
    <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
      <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>COLLECTION BANK HEAD</label>
      <select
        className="form-control input-sm"
        value={bankAccountCode}
        onChange={(e) => setBankAccountCode(e.target.value)}
      >
        {(filters.bankHeads || []).map((h) => (
          <option key={h.account_code} value={h.account_code}>{h.account_name}</option>
        ))}
      </select>
    </div>
  );
  const dateField = (
    <div className="col-md-3 form-group">
      <label htmlFor="scheduled-execution-date" style={{ color: '#fff' }}>{executionPage && activityDateBasis === 'scheduled' ? 'Schedule Execution Date' : 'Execution or report date'}</label>
      <input
        id="scheduled-execution-date"
        type="date"
        className="form-control input-sm"
        value={executionDateFilter}
        onChange={(event) => {
          const value = event.target.value;
          const basis = mode === 'execute' && value && value < getTodayIsoIst() ? 'scheduledHistory' : 'scheduled';
          setExecutionDateFilter(value);
          setActivityDateBasis(basis);
          loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, trackedEntryIds, null, { execDate: value, activityDateBasis: basis });
        }}
      />
    </div>
  );
  const selectedReady = visibleRows.filter(row => selected[rowKey(row)] && canExecuteToday(row)).length;
  const sendAndRefresh = (
    <>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={loading}
        onClick={() => handleAction('/api/mandates/predebit/execute', { bankAccountCode })}
      >
        {retryFailed ? 'Retry Execution' : 'Send Execution'} {checkedCount > 0 ? `(${selectedReady})` : ''}
      </button>
      <button
        type="button"
        className="btn btn-info btn-sm"
        disabled={loading}
        onClick={() => handleAction('/api/mandates/predebit/sync-execution-status', { bankAccountCode })}
      >
        Get Execution Status {checkedCount > 0 ? `(${checkedCount})` : ''}
      </button>
    </>
  );
  const bankAction = (
    <button
      type="button"
      className="btn btn-warning btn-sm"
      disabled={loading}
      onClick={() => handleAction(
        '/api/mandates/predebit/update-bank',
        { bankAccountCode, branchId },
        { requireSelection: branchId === 'All', allowChunking: false }
      )}
    >
      Bank Update
    </button>
  );
  const statusField = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#1f2937', padding: '2px 8px', borderRadius: 3 }}>
      <span style={{ fontWeight: 700, color: '#cbd5e1' }}>{executionPage ? 'EXECUTION STATUS' : 'STATUS:'}</span>
      <select aria-label="Execution status"
        className="form-control input-sm"
        style={{ height: 22, padding: '1px 6px', fontSize: 11, width: 'auto' }}
        value={execStatusFilter}
        onChange={(e) => {
          const val = e.target.value;
          setExecStatusFilter(val);
          setSelected({});
          loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, trackedEntryIds, null, { execStatus: val });
        }}
      >
        <option value="All">{executionPage ? 'All' : 'All Shown'}</option>
        {mode === 'execute' ? (
          <><option value="pending">Pending</option><option value="failed">Failed</option></>
        ) : (
          <option value="failed">Failed</option>
        )}
        <option value="initiated">Initiated (In-Progress)</option>
        <option value="success">Success</option>
      </select>
    </div>
  );

  return (
    <div className={`container-fluid nd-predebit ${mode === 'notify' ? 'nd-predebit-notification mandate-queue notify-board' : 'nd-execution'}${executionPage ? ' mandate-queue' : ''}${compactExecution ? ' queue-compact' : ''}`} style={{ paddingBottom: 24 }}>
      <style>{`
        .nd-predebit .page-header { border-bottom: 1px solid #b8cfe2 !important; }
        .nd-predebit .nd-predebit-filters {
          background: linear-gradient(145deg, #fff, #edf5fb) !important;
          color: #173954 !important;
          border: 1px solid #c8dbea;
          border-radius: 12px !important;
          box-shadow: 0 3px 0 #b9d0e5, 0 8px 18px #1437541c;
        }
        .nd-predebit .nd-predebit-filters > .row:first-child {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 4px 14px;
          margin-inline: 0;
        }
        .nd-predebit .nd-predebit-filters > .row:first-child::before,
        .nd-predebit .nd-predebit-filters > .row:first-child::after { display: none; }
        .nd-predebit .nd-predebit-filters > .row:first-child > .form-group { width: auto; min-width: 0; padding: 0; }
        .nd-predebit .nd-predebit-filters .form-control {
          border: 1px solid #b7d1e7;
          border-radius: 7px;
        }
        .nd-predebit .nd-predebit-filters label { color: #173954 !important; }
        .nd-predebit .nd-predebit-filters .nd-notify-date-row { border-color: #c8dbea !important; }
        .nd-predebit .nd-predebit-filters .nd-notify-log-label { color: #294b68 !important; }
        .nd-predebit .nd-predebit-filters .btn { margin-bottom: 4px; }
        .nd-predebit .nd-predebit-list-heading {
          background: var(--nd-dark, linear-gradient(115deg, #10314f, #185f91)) !important;
          border-radius: 10px 10px 0 0;
        }
        .nd-predebit .nd-predebit-list-heading > span { color: #e6f3ff !important; }
        .nd-predebit .table-responsive { scrollbar-color: #789fbe #edf4fa; }
        .nd-predebit table thead th {
          position: sticky;
          top: 0;
          z-index: 2;
          background: #1b4e76 !important;
          color: #fff !important;
        }
        .nd-predebit .nd-predebit-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .nd-predebit .nd-predebit-toolbar > .btn { margin: 0; }
        .nd-execution .nd-predebit-filters { display: grid; gap: 10px; }
        .nd-execution .nd-predebit-filters > .row:first-child { display: contents; }
        .nd-execution .execution-dates { display: contents; }
        .nd-execution .execution-dates::before, .nd-execution .execution-dates::after { display: none; }
        .nd-execution .nd-predebit-filters .form-group { width: auto; min-width: 0; padding: 0; margin: 0 !important; }
        .nd-execution .form-group label { font-size: 11px; text-transform: uppercase; font-weight: 700; }
        .nd-execution .nd-predebit-filters > div:not(.row) { grid-column: 1 / -1; min-width: 0; }
        .nd-execution .execution-options > * { background: #e0edf8 !important; border-radius: 6px !important; min-height: 30px; max-width: 100%; flex-wrap: wrap; }
        .nd-execution .execution-options span { color: #173954 !important; }
        .nd-execution .execution-options select { max-width: 100%; }
        .nd-execution .table-responsive { overflow: visible !important; max-height: none !important; }
        .nd-execution .table-responsive > table { width: 100% !important; min-width: 0 !important; table-layout: fixed; }
        .nd-execution .table :is(th,td,code,.label,span) {
          white-space: normal !important; overflow-wrap: anywhere; min-width: 0 !important;
          vertical-align: middle; line-height: 1.4;
        }
        .nd-execution .table :is(th,td) { padding: 7px 4px !important; font-size: clamp(10px,.72vw,13px) !important; }
        .nd-execution .table input:not([type=checkbox]) { min-width: 0 !important; max-width: 100%; }
        .nd-execution .table tbody tr:hover td { background: #e5f2fc; }
        .nd-execution .table td:nth-child(5) { font-variant-numeric: tabular-nums; }
        @media (min-width: 768px) {
          .nd-execution .nd-predebit-filters { grid-template-columns: repeat(2,minmax(0,1fr)); }
        }
        @media (min-width: 1100px) {
          .nd-execution .nd-predebit-filters { grid-template-columns: 1fr 1.5fr 1fr 1.3fr; }
        }
        @media (max-width: 1099px) {
          .nd-execution .table, .nd-execution .table :is(thead,tbody) { display: block; }
          .nd-execution .table tr { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,215px),1fr)); border-bottom: 3px solid #bdd3e6; }
          .nd-execution .table thead th:not(:last-child) { display: none; }
          .nd-execution .table thead th:last-child::before { content: "Select all"; margin-right: 8px; }
          .nd-execution .table td { font-size: 13px !important; text-align: left !important; max-width: none !important; padding: 8px !important; }
          .nd-execution .table td[data-field]::before { display: block; content: attr(data-field); color: #27557c; font-size: 11px; font-weight: 700; margin-bottom: 3px; }
          .nd-execution .table td[colspan] { grid-column: 1 / -1; }
        }
        .nd-predebit-notification .table-responsive > table {
          width: 100%;
          min-width: 960px;
          table-layout: fixed;
        }
        .nd-predebit-notification table :is(th, td) {
          white-space: normal !important;
          overflow-wrap: anywhere;
          min-width: 0 !important;
          vertical-align: middle;
        }
        .nd-predebit-notification table thead th:first-child { width: 3%; }
        .nd-predebit-notification table thead th:nth-child(2) { width: 12%; }
        .nd-predebit-notification table thead th:nth-child(4),
        .nd-predebit-notification table thead th:nth-child(7) { width: 13%; }
        .nd-predebit-notification table thead th:nth-child(5),
        .nd-predebit-notification table thead th:nth-child(6) { width: 5%; }
        .nd-predebit-notification table thead th:nth-last-child(2) { width: 11%; }
        .nd-predebit-notification table thead th:last-child { width: 3%; }
        .nd-predebit-notification table td input:not([type=checkbox]) { width: 100%; min-width: 0 !important; max-width: 100%; }
        .nd-predebit-notification table tbody tr:nth-child(odd) > td { background: #f8fbfe; }
        .nd-predebit-notification table.nd-notify-compact-list thead th:nth-child(7) { width: 25%; }
        .nd-predebit-notification table.nd-notify-compact-list thead th:nth-last-child(2) { width: 9%; }
        .nd-predebit-notification table.nd-notify-compact-list :is(th, td) { padding: 5px 6px !important; }
        .nd-predebit-notification table.nd-notify-compact-list tbody tr:nth-child(odd) > td { background: #fff9e7; }
        .nd-predebit-notification table.nd-notify-compact-list tbody tr:hover > td { background: #e7f2fb; }


        @media (max-width: 767px) {
          .nd-predebit-notification .nd-predebit-filters > .row:first-child { grid-template-columns: repeat(2,minmax(0,1fr)); }
          .nd-predebit-notification .nd-predebit-filters { padding: 10px 12px !important; }
          .nd-predebit-notification .nd-predebit-filters :is(.btn-toolbar, .btn-group) { display: flex; flex-wrap: wrap; gap: 4px; }
        }
      `}</style>
      <div className="toolbar row" style={{ marginBottom: 10 }}>
        <div className="col-sm-12">
          <div
            className="page-header"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              margin: '8px 0 12px',
              borderBottom: '2px solid #DE3E07',
              paddingBottom: 6,
            }}
          >
            <h3 style={{ margin: 0, color: '#1e3a8a', fontWeight: 700, fontSize: 18 }}>
              {TITLES[mode] || 'PREDEBIT'}
            </h3>
            {(executionPage || compactMandateList) && (
              <button type="button" className="btn btn-link btn-xs" aria-expanded={showOptions}
                onClick={() => setShowOptions(value => !value)}>
                {showOptions ? 'Fewer options' : 'More options'}
              </button>
            )}
            {['test', 'sandbox'].includes(filters.setuMode) && <span
              className={`label ${isTestMode ? 'label-warning' : 'label-danger'}`}
              style={{ fontSize: 11, padding: '5px 9px' }}
            >
              {filters.setuMode === 'test'
                ? 'TEST MODE (Safe Simulator - No Real UPI Debits)'
                : 'UAT SANDBOX MODE'}
            </span>}
          </div>
        </div>
      </div>

      {progress && (
        <div className="alert alert-warning" style={{ padding: '8px 12px', fontWeight: 600 }}>
          Processing Batch {progress.chunk} / {progress.totalChunks} ({progress.processed} / {progress.total} records)... Please keep this tab open.
        </div>
      )}
      <StatusAlert type="success" message={msg} onClose={() => setMsg('')} />
      {warnMsg && <div className="alert alert-warning" style={{ padding: '8px 12px', fontWeight: 600 }}>{warnMsg}</div>}
      {err && <div className="alert alert-danger" style={{ padding: '8px 12px' }}><strong>Failed Â· </strong>{displayMessage(err, 'Check the latest status.')}</div>}
      {lastResults.length > 0 && (() => {
        const isDupResult = (r) => !r.ok && (r.errorCode === 'invalid-sequence-number' || /already\s*succeeded/i.test(r.message || ''));
        const okResults = lastResults.filter((r) => outcome(r) === 'success');
        const failResults = lastResults.filter((r) => ['failed', 'skipped'].includes(outcome(r)));
        const pendingResults = lastResults.filter((r) => outcome(r) === 'pending');
        const dupResults = lastResults.filter(isDupResult);
        const autoHealedCount = okResults.filter((r) => r.retriedFromSeq).length;
        const filteredResults = resultFilter === 'ok'
          ? okResults
          : resultFilter === 'failed'
          ? failResults
          : resultFilter === 'pending'
          ? pendingResults
          : resultFilter === 'dup_seq'
          ? dupResults
          : lastResults;
        const maxDisplay = showAllResults ? filteredResults.length : 20;
        return (
          <div className="alert alert-info" style={{ padding: '8px 12px', fontSize: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <div style={{ fontWeight: 700 }}>
                {mode === 'notify' ? 'Notification Report' : 'Execution Report'} ({lastResults.length} total Â· {okResults.length} succeeded{pendingResults.length ? ` Â· ${pendingResults.length} awaiting result` : ''}{autoHealedCount ? ` (${autoHealedCount} auto-synced Seq +1)` : ''} Â· {failResults.length} failed/skipped)
              </div>
              <div className="btn-group btn-group-xs">
                <button type="button" className={`btn ${resultFilter === 'all' ? 'btn-primary' : 'btn-default'}`} onClick={() => setResultFilter('all')}>
                  All ({lastResults.length})
                </button>
                <button type="button" className={`btn ${resultFilter === 'ok' ? 'btn-success' : 'btn-default'}`} onClick={() => setResultFilter('ok')}>
                  Success ({okResults.length})
                </button>
                <button type="button" className={`btn ${resultFilter === 'failed' ? 'btn-danger' : 'btn-default'}`} onClick={() => setResultFilter('failed')}>
                  Failed / Skipped ({failResults.length})
                </button>
                {pendingResults.length > 0 && (
                  <button type="button" className={`btn ${resultFilter === 'pending' ? 'btn-warning' : 'btn-default'}`} onClick={() => setResultFilter('pending')}>
                    Awaiting result ({pendingResults.length})
                  </button>
                )}
                {dupResults.length > 0 && (
                  <button type="button" className={`btn ${resultFilter === 'dup_seq' ? 'btn-warning' : 'btn-default'}`} onClick={() => setResultFilter('dup_seq')}>
                    Duplicate Seq ({dupResults.length})
                  </button>
                )}
              </div>
            </div>

            {mode === 'notify' && dupResults.length > 0 && (
              <div style={{ background: '#fefce8', border: '1px solid #f59e0b', borderRadius: 3, padding: '8px 10px', marginBottom: 8, color: '#78350f', fontSize: 11.5 }}>
                <div style={{ fontWeight: 700, marginBottom: 3 }}>
                  Why {dupResults.length} notification(s) were rejected by Setu (invalid-sequence-number):
                </div>
                <div style={{ marginBottom: 6 }}>
                  Setu confirms the sequence was used. The original debit date still needs verification. Eligible mandates can use the selected execution date for a new request.
                </div>
              </div>
            )}

            {filteredResults.slice(0, maxDisplay).map((r, i) => (
              <ResultCard key={i} row={r} />
            ))}
            {filteredResults.length > 20 && (
              <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontStyle: 'italic' }}>
                  Showing {Math.min(filteredResults.length, maxDisplay)} of {filteredResults.length} matching records.
                </span>
                <button type="button" className="btn btn-default btn-xs" onClick={() => setShowAllResults((v) => !v)}>
                  {showAllResults ? 'Show Top 20 Only' : `Show All ${filteredResults.length}`}
                </button>
              </div>
            )}
          </div>
        );
      })()}

      <div className={compactMandateList ? 'nd-predebit-filters notify-grid' : 'nd-predebit-filters'} style={{ background: '#0d0d0d', color: '#fff', padding: '12px 15px', borderRadius: 2, marginBottom: 14 }}>
        <div className="row">
          <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>BRANCH</label>
            <select
              className="form-control input-sm"
              value={branchId}
              onChange={async (e) => {
                const val = e.target.value;
                setBranchId(val);
                try {
                  const f = await apiFetch(`/api/mandates/predebit/filters?branchId=${encodeURIComponent(val)}`);
                  setFilters(f);
                  if (f.defaultBankAccountCode) setBankAccountCode(String(f.defaultBankAccountCode));
                } catch { /* fallback to current filters */ }
                loadGrid(val, loanId, frequency, rowLimit, uniquePerLoan);
                loadNotifLog(val, loanId, frequency, rowLimit, notifSentDate, notifStatusFilter);
              }}
            >
              {(filters.caller?.roleId === '1' || ['Administrator', 'Auditor', 'SuperAdministrator', 'Director'].includes(filters.caller?.groupName)) && <option value="All">All</option>}
              {(filters.branches || []).map((b) => (
                <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3 form-group" style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>LOAN ACCOUNT</label>
            <select
              className="form-control input-sm"
              value={loanId}
              onChange={(e) => {
                setLoanId(e.target.value);
                loadGrid(branchId, e.target.value, frequency, rowLimit, uniquePerLoan);
                loadNotifLog(branchId, e.target.value, frequency, rowLimit, notifSentDate, notifStatusFilter);
              }}
            >
              <option value="All">All</option>
              {(filters.loans || []).map((l) => (
                <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>
              ))}
            </select>
          </div>
          <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>FREQUENCY</label>
            <select
              className="form-control input-sm"
              value={frequency}
              onChange={(e) => {
                setFrequency(e.target.value);
                loadGrid(branchId, loanId, e.target.value, rowLimit, uniquePerLoan);
                loadNotifLog(branchId, loanId, e.target.value, rowLimit, notifSentDate, notifStatusFilter);
              }}
            >
              {(filters.frequencies || ['All']).map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </div>
          <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>QUICK SEARCH</label>
            <input
              className="form-control input-sm"
              placeholder="Name / ID / LoanId / UMN..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          {!executionPage && !compactMandateList && rowLimitField}
          {mode === 'retry' && bankField}
          {mode === 'notify' && (
            <div className="form-group">
              <label htmlFor="notification-bank">DEFAULT COLLECTION BANK</label>
              <input id="notification-bank" className="form-control input-sm" readOnly
                value={filters.bankHeads?.find(h => String(h.account_code) === String(filters.defaultBankAccountCode))?.account_name || 'No default bank for this branch'} />
            </div>
          )}
        </div>
        {executionPage && (
          <>
            <div className="queue-actions">
              {statusField}
              {dateField}
              <div className="queue-buttons">{sendAndRefresh}</div>
              {bankField}
              {bankAction}
            </div>
            <div className="queue-counts" aria-live="polite">
              <span>All Mandate: {visibleRows.length}</span>
              {Object.entries(statusTotals).map(([status, count]) => (
                <span key={status} className={status}>{status}: {count}</span>
              ))}
            </div>
          </>
        )}
        {(!executionPage || showOptions) && <>
        {executionPage && rowLimitField}

        {mode !== 'notify' && (
          <div className="row execution-dates">
            {!executionPage && dateField}
            {mode === 'execute' && (
              <div className="col-md-3 form-group">
                <label htmlFor="execution-date-basis" style={{ color: '#fff' }}>Date basis</label>
                <select id="execution-date-basis" className="form-control input-sm" value={activityDateBasis}
                  disabled={!executionDateFilter} onChange={(event) => {
                    const value = event.target.value;
                    setActivityDateBasis(value);
                    loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, trackedEntryIds, null, { activityDateBasis: value });
                  }}>
                  <option value="scheduled">Scheduled execution queue</option>
                  <option value="scheduledHistory">Scheduled execution history</option>
                  <option value="notification">Current report Â· Notification date</option>
                  <option value="execution">Current report Â· Actual execution date</option>
                  <option value="all">Current report Â· All activity</option>
                </select>
              </div>
            )}
          </div>
        )}

        {mode === 'notify' && (
          <div className="row nd-notify-date-row" style={{ marginTop: 2, marginBottom: 8, paddingTop: 6, borderTop: '1px solid #ffffff30' }}>
            <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>NOTIFICATION STATUS</label>
              <select
                className="form-control input-sm"
                value={notifStatusFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setNotifStatusFilter(v);
                  loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, trackedEntryIds, null, { notifStatus: v, execDate: notifyExecDate });
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, v);
                }}
              >
                <option value="All">All Statuses</option>
                <option value="sent_today">Sent Today</option>
                <option value="success">Success</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="others">Others (Pending / Not Sent)</option>
              </select>
            </div>
            <div className="col-md-2 form-group" style={{ marginBottom: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }} htmlFor="notification-send-execution-date">SCHEDULED EXECUTION DATE</label>
              <input
                type="date"
                className="form-control input-sm"
                id="notification-send-execution-date"
                value={notifyExecDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setNotifyExecDate(val);
                  setDateOverrides({});
                  loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, trackedEntryIds, null, { notifStatus: notifStatusFilter, execDate: val, dueFilter });
                }}
              />
            </div>
            {(!compactMandateList || showOptions) && <>
            {compactMandateList && rowLimitField}
            <div className="col-md-2 form-group" style={{ marginBottom: 4 }}>
              <label htmlFor="notification-log-execution-date" style={{ fontSize: 11, fontWeight: 700 }}>LOG EXECUTION DATE</label>
              <input
                id="notification-log-execution-date"
                type="date"
                className="form-control input-sm"
                value={notifLogExecDate}
                onChange={(event) => {
                  const value = event.target.value;
                  setNotifLogExecDate(value);
                  setNotifyView('log');
                  setSelected({});
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, notifStatusFilter, value);
                }}
              />
            </div>
            <div className="col-md-2 form-group" style={{ marginBottom: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: '#38bdf8' }}>DUE SCHEDULE</label>
              <select
                className="form-control input-sm"
                value={dueFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setDueFilter(val);
                  setNotifyView('mandates');
                  loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, includeTodayProcessed, trackedEntryIds, null, { notifStatus: notifStatusFilter, execDate: notifyExecDate, dueFilter: val });
                }}
              >
                <option value="All">All Mandates</option>
                <option value="due_ready">Due Ready (&lt;= Tomorrow)</option>
                <option value="exact_due">Exact Due Date Match</option>
                <option value="overdue">Overdue / Due Today</option>
                <option value="future">Future Due (&gt; Tomorrow)</option>
                <option value="expired">Expired Mandate</option>
              </select>
            </div>
            <div className="col-md-3 form-group" style={{ marginBottom: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: '#86efac' }}>SENT LOG DATE FILTER</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="date"
                  className="form-control input-sm"
                  value={notifSentDate === 'All' ? '' : notifSentDate}
                  onChange={(e) => {
                    const val = e.target.value || 'All';
                    setNotifSentDate(val);
                    setNotifyView('log');
                    setSelected({});
                    loadNotifLog(branchId, loanId, frequency, rowLimit, val, notifStatusFilter);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-default btn-xs"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => {
                    const td = filters.todayIso || '';
                    setNotifSentDate(td);
                    setNotifyView('log');
                    setSelected({});
                    loadNotifLog(branchId, loanId, frequency, rowLimit, td, notifStatusFilter);
                  }}
                >
                  Today
                </button>
              </div>
            </div>
            <div className="col-md-5" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingTop: 18, fontSize: 11 }}>
              <span className="nd-notify-log-label" style={{ color: '#e5e7eb', fontWeight: 700 }}>
                {notifSentDate && notifSentDate !== 'All' ? `Sent ${isoToDdMmmYyyy(notifSentDate)}:` : 'Sent Log:'}
              </span>
              <button
                type="button"
                className="btn btn-xs"
                style={{ background: '#334155', color: '#fff', fontWeight: 700 }}
                onClick={() => {
                  setNotifyView('log');
                  setNotifStatusFilter('All');
                  setSelected({});
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, 'All');
                }}
              >
                All Sent ({notifLogSummary.total})
              </button>
              <button
                type="button"
                className="btn btn-xs"
                style={{ background: '#166534', color: '#fff', fontWeight: 700 }}
                onClick={() => {
                  setNotifyView('log');
                  setNotifStatusFilter('success');
                  setSelected({});
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, 'success');
                }}
              >
                Success ({notifLogSummary.success})
              </button>
              <button
                type="button"
                className="btn btn-xs"
                style={{ background: '#92400e', color: '#fff', fontWeight: 700 }}
                onClick={() => {
                  setNotifyView('log');
                  setNotifStatusFilter('pending');
                  setSelected({});
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, 'pending');
                }}
              >
                Pending ({notifLogSummary.pending})
              </button>
              <button
                type="button"
                className="btn btn-xs"
                style={{ background: '#991b1b', color: '#fff', fontWeight: 700 }}
                onClick={() => {
                  setNotifyView('log');
                  setNotifStatusFilter('failed');
                  setSelected({});
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, 'failed');
                }}
              >
                Failed ({notifLogSummary.failed})
              </button>
              <button
                type="button"
                className="btn btn-xs"
                style={{ background: '#475569', color: '#fff', fontWeight: 700 }}
                onClick={() => {
                  setNotifyView('log');
                  setNotifStatusFilter('others');
                  setSelected({});
                  loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, 'others');
                }}
              >
                Others ({notifLogSummary.others})
              </button>
            </div>
            </>}
          </div>
        )}

        <div className="notify-actions" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 }}>
          <div className="btn-toolbar nd-predebit-toolbar" style={{ margin: 0 }}>
            {mode === 'notify' ? (
              <>
                {notifyView === 'mandates' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={loading}
                    onClick={() => handleAction('/api/mandates/predebit/send-notification')}
                  >
                    Send Notification {checkedCount > 0 ? `(${checkedCount})` : ''}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-info btn-sm"
                  disabled={loading}
                  onClick={() => handleAction('/api/mandates/predebit/refresh-notification-status')}
                >
                  Get Notification Status {checkedCount > 0 ? `(${checkedCount})` : ''}
                </button>
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  disabled={loading}
                  onClick={() => handleAction('/api/mandates/predebit/refresh-mandate-status')}
                >
                  Mandate Update Status
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-default btn-sm"
                  disabled={loading || !readyExecCount}
                  onClick={selectReadyExecutions}
                >
                  Select All Ready Today ({readyExecCount})
                </button>
                {!executionPage && <>{sendAndRefresh}{bankAction}</>}
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  disabled={loading}
                  onClick={() => handleAction('/api/mandates/predebit/refresh-mandate-status')}
                >
                  Mandates Update Status
                </button>
              </>
            )}
          </div>

          {mode !== 'notify' && (
            <div className="execution-options" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, fontSize: 11 }}>
              {!executionPage && statusField}
              {initiatedCount > 0 && (
                <button
                  type="button"
                  className="btn btn-warning btn-xs"
                  style={{ fontWeight: 700 }}
                  onClick={selectInitiatedRows}
                >
                  Select Initiated ({initiatedCount})
                </button>
              )}
              <label style={{ margin: 0, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, color: '#facc15', background: '#1f2937', padding: '4px 10px', borderRadius: 3 }}>
                <input
                  type="checkbox"
                  checked={uniquePerLoan}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setUniquePerLoan(val);
                    loadGrid(branchId, loanId, frequency, rowLimit, val, includeInitiated, includeTodayProcessed, trackedEntryIds);
                  }}
                />
                {mode === 'retry' ? 'Unique Loan Only (Latest Failed)' : 'Oldest Pending Only (1 per Loan)'}
              </label>
              <label style={{ margin: 0, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, color: '#e5e7eb', background: '#1f2937', padding: '4px 10px', borderRadius: 3 }}>
                <input
                  type="checkbox"
                  checked={includeInitiated}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setIncludeInitiated(val);
                    loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, val, includeTodayProcessed, trackedEntryIds);
                  }}
                />
                Include In-Progress (Initiated)
              </label>
              <label style={{ margin: 0, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, color: '#86efac', background: '#1f2937', padding: '4px 10px', borderRadius: 3 }}>
                <input
                  type="checkbox"
                  checked={includeTodayProcessed}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setIncludeTodayProcessed(val);
                    loadGrid(branchId, loanId, frequency, rowLimit, uniquePerLoan, includeInitiated, val, trackedEntryIds);
                  }}
                />
                Keep Executed / Synced Today
              </label>
            </div>
          )}
        </div>
        </>}
        {compactMandateList && (
          <div className="queue-counts" aria-live="polite">
            <span>All Mandate: {visibleRows.length}</span>
            {Object.entries(statusTotals).map(([key,count])=><span key={key} className={key}>{key}: {count}</span>)}
          </div>
        )}
      </div>

      <div className="panel panel-white" style={{ borderColor: '#d9d9d9' }}>
        <div
          className="nd-predebit-list-heading"
          style={{
            background: '#0d0d0d',
            color: '#fff',
            padding: '8px 12px',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <span style={{ fontWeight: 700, fontSize: 12 }}>
              {mode === 'notify' && notifyView === 'log'
                ? `SENT NOTIFICATIONS LOG (${notifSentDate && notifSentDate !== 'All' ? isoToDdMmmYyyy(notifSentDate) : 'RECENT'})`
                : (PANEL_TITLES[mode] || 'MANDATES LIST')}
            </span>
            {executionPage && showOptions && !executionDateFilter && (
              <span style={{ fontSize: 11, color: '#93c5fd', fontWeight: 600 }}>
                Due up to {isoToDdMmmYyyy(filters.todayIso || getTodayIsoIst())} (today &amp; previous days Â· today&apos;s notifications appear tomorrow)
              </span>
            )}
            {mode === 'notify' && (!compactMandateList || showOptions) && (
              <div className="btn-group btn-group-xs">
                <button
                  type="button"
                  className={`btn ${notifyView === 'mandates' ? 'btn-warning' : 'btn-default'}`}
                  style={{ fontWeight: 700 }}
                  onClick={() => { setNotifyView('mandates'); setSelected({}); }}
                >
                  All Mandates ({rows.length})
                </button>
                <button
                  type="button"
                  className={`btn ${notifyView === 'log' ? 'btn-warning' : 'btn-default'}`}
                  style={{ fontWeight: 700 }}
                  onClick={() => {
                    setNotifyView('log');
                    setSelected({});
                    loadNotifLog(branchId, loanId, frequency, rowLimit, notifSentDate, notifStatusFilter);
                  }}
                >
                  Sent Date Log ({notifLogSummary.total})
                </button>
              </div>
            )}
          </div>
          <span style={{ fontSize: 11, color: '#facc15', fontWeight: 700 }}>
            {visibleRows.length} RECORDS
            {mode !== 'notify' && readyExecCount > 0 ? ` (${readyExecCount} READY)` : ''}
            {mode !== 'notify' && wait24Count > 0 ? ` (${wait24Count} WAIT 24H)` : ''}
            {checkedCount > 0 ? ` (${checkedCount} SELECTED)` : ''}
          </span>
        </div>
        {mode === 'notify' && notifyView === 'log' && notifLogSummary.pending > 0 && (
          <div style={{ background: '#fefce8', borderBottom: '1px solid #fde047', padding: '6px 12px', fontSize: 11.5, color: '#854d0e', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span>
              <strong>{notifLogSummary.pending} notification(s)</strong> sent on this date are still <strong>PENDING</strong> sync (Setu webhooks are currently not arriving on this server â€” select pending rows and click <strong>Get Notification Status</strong> to fetch live status).
            </span>
            <button
              type="button"
              className="btn btn-warning btn-xs"
              style={{ fontWeight: 700 }}
              onClick={selectPendingInLog}
            >
              Select All Pending ({notifLogSummary.pending})
            </button>
          </div>
        )}
        <div className="panel-body table-responsive" style={{ padding: 0, maxHeight: 580, overflow: 'auto' }}>
          <table className={`table table-bordered table-condensed${compactMandateList ? ' nd-notify-compact-list' : ''}`} style={{ marginBottom: 0, fontSize: 11 }}>
            {mode !== 'notify' && (
              <colgroup>
                {(compactExecution ? [3, 15, 7, 17, 6, 4, 25, 7, 7, 7, 2] : [3, 10, 6, 12, 6, 4, 14, 6, 7, 8, 12, 9, 3]).map((width, index) => (
                  <col key={index} style={{ width: width + '%' }} />
                ))}
              </colgroup>
            )}
            <thead>
              <tr style={{ background: '#DE3E07', color: '#FFFFCC' }}>
                <th style={{ whiteSpace: 'nowrap' }}>SNo</th>
                <th style={{ whiteSpace: 'nowrap', minWidth: 190 }}>Member Full Name</th>
                <th style={{ whiteSpace: 'nowrap' }}>Loan ID</th>
                <th style={{ whiteSpace: 'nowrap' }}>Mandate / Subscription Id</th>
                <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Amount</th>
                <th style={{ whiteSpace: 'nowrap' }}>{mode === 'notify' ? (notifyView === 'log' ? 'Notif Seq' : 'Next Seq No') : 'Seq No'}</th>
                <th style={{ whiteSpace: 'nowrap' }}>UMN</th>
                <th style={{ whiteSpace: 'nowrap' }}>Frequency</th>
                <th style={{ whiteSpace: 'nowrap' }}>Due Date</th>
                <th style={{ whiteSpace: 'nowrap' }}>{mode === 'notify' ? 'Notif Status' : 'Status'}</th>
                {!compactTable && <>
                <th style={{ whiteSpace: 'nowrap' }}>{mode === 'notify' ? 'Sent Notification Details' : 'Setu Execution'}</th>
                <th style={{ whiteSpace: 'nowrap' }}>{mode === 'execute' && ['notification', 'execution', 'all'].includes(activityDateBasis) ? 'Reported execution date' : 'Scheduled execution date'}</th>
                </>}
                <th style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                  <input
                    type="checkbox"
                    checked={(() => {
                      const elig = visibleRows.filter(isSelectableRow);
                      return elig.length > 0 && elig.every((r) => selected[rowKey(r)]);
                    })()}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r, idx) => {
                const k = rowKey(r);
                return (
                  <tr
                    key={k}
                    style={{
                      background: mode === 'notify' && r.dueBucket === 'expired'
                        ? '#fef2f2'
                        : mode === 'notify' && r.dueBucket === 'future'
                        ? '#f0f9ff'
                        : idx % 2 === 0 ? '#fdf6e3' : '#fff',
                    }}
                  >
                    <td data-field="SNo">{idx + 1}</td>
                    <td data-field="Member full name" style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                      {r.name}
                    </td>
                    <td data-field="Loan ID" style={{ whiteSpace: 'nowrap' }}><strong>{r.LoanId}</strong></td>
                    <td data-field="Mandate / Subscription ID" style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{r.subscription_id}</td>
                    <td data-field="Amount" style={{ textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{r.EmiAmount}</td>
                    <td data-field="Seq no" style={{ whiteSpace: 'nowrap' }}>
                      {mode === 'notify' && notifyView === 'mandates' ? (
                        <div>
                          <input
                            type="number"
                            min="2"
                            readOnly={filters.isLiveProduction}
                            title={filters.isLiveProduction ? 'Set automatically from this mandateâ€™s notification history' : undefined}
                            className="form-control input-sm"
                            style={{ height: 24, fontSize: 11, padding: '2px 6px', width: 64 }}
                            value={(filters.isLiveProduction ? r.sequenceNumber : seqOverrides[k] ?? r.sequenceNumber) ?? ''}
                            onChange={(e) => setSeqOverrides({ ...seqOverrides, [k]: e.target.value })}
                          />
                          {r.seqAdjustedFromSetu && (
                            <div style={{ fontSize: 9.5, color: '#166534', fontWeight: 700, marginTop: 1 }} title={`Setu confirmed Seq #${r.seqAdjustedFromSetu} already used`}>
                              Setu #{r.seqAdjustedFromSetu}+1
                            </div>
                          )}
                        </div>
                      ) : r.sequenceNumber}
                    </td>
                    <td data-field="UMN" style={{ whiteSpace: 'nowrap' }}>{r.umn}</td>
                    <td data-field="Frequency" style={{ whiteSpace: 'nowrap' }}>{r.frequency}</td>
                    <td data-field="Due date" style={{ whiteSpace: 'nowrap' }}>
                      <span>{r.duedate || '-'}</span>
                      {mode === 'notify' && notifyView === 'mandates' && r.dueBucket === 'expired' && (
                        <span
                          style={{ marginLeft: 4, fontSize: 9.5, padding: '1px 4px', borderRadius: 2, background: '#fee2e2', color: '#991b1b', fontWeight: 700 }}
                          title={r.endDateDisplay ? `Mandate end date ${r.endDateDisplay} has passed` : 'Mandate end date passed'}
                        >
                          EXPIRED{r.endDateDisplay ? ` (${r.endDateDisplay})` : ''}
                        </span>
                      )}
                      {mode === 'notify' && notifyView === 'mandates' && r.dueBucket === 'future' && (
                        <span style={{ marginLeft: 4, fontSize: 9.5, padding: '1px 4px', borderRadius: 2, background: '#dbeafe', color: '#1e40af', fontWeight: 700 }}>
                          FUTURE DUE
                        </span>
                      )}
                      {mode === 'notify' && notifyView === 'mandates' && r.dueBucket === 'no_unpaid' && (
                        <span style={{ marginLeft: 4, fontSize: 9.5, color: '#991b1b', fontWeight: 700 }}>
                          NO UNPAID
                        </span>
                      )}
                      {mode === 'notify' && notifyView === 'mandates' && r.nextDueDate && r.dueBucket === 'overdue' && (
                        <div style={{ fontSize: 9.5, color: '#475569' }}>Next: {r.nextDueDate}</div>
                      )}
                    </td>
                    <td data-field="Status" style={{ whiteSpace: 'nowrap' }}>
                      {mode === 'notify'
                        ? (() => {
                            const stRaw = String((notifyView === 'log' ? r.status : r.lastNotifStatus) || '').toLowerCase();
                            const pal = STATUS_BADGES[stRaw] || { bg: '#f1f5f9', color: '#475569' };
                            return (
                              <span>
                                <span style={{ display: 'inline-block', padding: '1px 6px', borderRadius: 3, fontWeight: 700, fontSize: 10.5, background: pal.bg, color: pal.color }}>
                                  {stRaw ? stRaw.toUpperCase() : 'NOT SENT'}
                                </span>
                                {r.sentToday && (
                                  <span style={{ marginLeft: 4, fontSize: 10, padding: '1px 5px', borderRadius: 3, background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>
                                    TODAY
                                  </span>
                                )}
                              </span>
                            );
                          })()
                        : (() => {
                            const st = String(r.ExecutionStatus || 'pending').toLowerCase();
                            const statusLabel = st === 'pending' && !r.lastExecId && !r.readOnlyActivity
                              ? 'NOT STARTED' : st.toUpperCase();
                            const pal = STATUS_BADGES[st] || STATUS_BADGES.pending;
                            return (
                              <span>
                                <span style={{ display: 'inline-block', padding: '1px 6px', borderRadius: 3, fontWeight: 700, fontSize: 10.5, background: pal.bg, color: pal.color }}>
                                  {statusLabel}
                                </span>
                                {r.MandateStatus && String(r.MandateStatus).toLowerCase() !== 'live' && (
                                  <span style={{ marginLeft: 4, fontSize: 10, color: '#b91c1c', fontWeight: 700 }}>
                                    ({String(r.MandateStatus).toUpperCase()})
                                  </span>
                                )}
                              </span>
                            );
                          })()}
                    </td>
                    {!compactTable && <>
                    {mode !== 'notify' ? (
                      <td data-field="Setu execution" style={{ whiteSpace: 'normal', minWidth: 230, maxWidth: 360, lineHeight: 1.35, wordBreak: 'break-word', fontSize: 10.5 }}>
                        {r.lastExecId ? (
                          <span title={r.lastExecDesc || ''}>
                            <code>{r.lastExecId}</code>{' '}
                            <span style={{ fontWeight: 700, color: r.lastExecStatus === 'failed' ? '#b91c1c' : r.lastExecStatus === 'success' ? '#15803d' : '#b45309' }}>
                              ({String(r.lastExecStatus || '').toUpperCase()})
                            </span>
                            {r.lastExecStatus === 'failed' && /insufficient|balance/i.test(r.lastExecDesc || '') && (
                              <span
                                style={{
                                  display: 'inline-block',
                                  marginLeft: 4,
                                  marginRight: 4,
                                  padding: '0px 5px',
                                  borderRadius: 3,
                                  background: '#fef2f2',
                                  border: '1px solid #fecaca',
                                  color: '#991b1b',
                                  fontWeight: 700,
                                  fontSize: 9.5,
                                }}
                              >
                                INSUFFICIENT FUNDS
                              </span>
                            )}
                            {r.lastExecDesc ? ` - ${r.lastExecDesc}` : ''}
                          </span>
                        ) : r.readOnlyActivity ? '-' : (
                          <span>Notification {String(r.notifStatus || 'unknown').toUpperCase()} Â· No execution ID</span>
                        )}
                      </td>
                    ) : (
                      <td data-field="Sent notification" style={{ whiteSpace: 'nowrap', fontSize: 10.5 }}>
                        {r.lastNotifId ? (
                          <span title={displayMessage(r.lastNotifRemark) || ''}>
                            <strong>Seq #{r.lastNotifSeq || r.sequenceNumber}</strong>
                            {' Â· '}For {r.lastNotifExecDate || '-'}
                            {' Â· '}Sent {formatSentShort(r.lastNotifSentAt)}
                            {' Â· '}<code>{r.lastNotifId}</code>
                            {displayMessage(r.lastNotifRemark) && displayMessage(r.lastNotifRemark) !== 'Status Update' ? ` Â· ${displayMessage(r.lastNotifRemark)}` : ''}
                          </span>
                        ) : '-'}
                      </td>
                    )}
                    <td data-field="Execution date">
                      {mode === 'notify' && notifyView === 'mandates' ? (
                        <input
                          type="date"
                          className="form-control input-sm"
                          style={{ height: 24, fontSize: 11, padding: '2px 6px', minWidth: 124 }}
                          value={toInputDateIso(dateOverrides[k] ?? r.NotificationDate ?? '')}
                          onChange={(e) => setDateOverrides({ ...dateOverrides, [k]: isoToDdMmmYyyy(e.target.value) })}
                        />
                      ) : mode !== 'notify' ? (
                        <span>{dateOverrides[k] ?? r.NotificationDate ?? 'â€”'}</span>
                      ) : (
                        <input
                          className="form-control input-sm"
                          style={{ height: 24, fontSize: 11, padding: '2px 6px', minWidth: 96 }}
                          readOnly
                          value={dateOverrides[k] ?? r.NotificationDate ?? ''}
                        />
                      )}
                      {r.readOnlyActivity && <div className="text-muted">Report history Â· {r.notifStatus || 'Unknown'} notification</div>}
                      {mode !== 'notify' && !r.readOnlyActivity && r.isFutureExecDate && (
                        <div style={{ fontSize: 9.5, color: '#1d4ed8', fontWeight: 700, marginTop: 1 }}>
                          SCHEDULED NEXT DAY (EXECUTABLE {r.NotificationDate})
                        </div>
                      )}
                      {mode !== 'notify' && !r.readOnlyActivity && !r.isFutureExecDate && r.isExpiredMandate && (
                        <div style={{ fontSize: 9.5, color: '#b91c1c', fontWeight: 700, marginTop: 1 }}>
                          MANDATE EXPIRED
                        </div>
                      )}
                      {mode !== 'notify' && !r.readOnlyActivity && !r.isFutureExecDate && !r.isExpiredMandate && r.isSuperseded && (
                        <div style={{ fontSize: 9.5, color: '#6b7280', fontWeight: 700, marginTop: 1 }}>
                          SUPERSEDED BY NEWER EXECUTION
                        </div>
                      )}
                      {mode !== 'notify' && !r.readOnlyActivity && !r.isFutureExecDate && !r.isExpiredMandate && !r.isSuperseded && r.isWaiting24h && (
                        <div style={{ fontSize: 9.5, color: '#b45309', fontWeight: 700, marginTop: 1 }}>
                          WAIT 24H Â· READY AT {r.readyAtDisplay || '24h after notification'}
                        </div>
                      )}
                      {mode === 'execute' && !r.readOnlyActivity && r.execDueReady && String(r.ExecutionStatus || 'pending').toLowerCase() === 'pending' && (
                        <div style={{ fontSize: 9.5, color: '#15803d', fontWeight: 700, marginTop: 1 }}>
                          READY NOW
                        </div>
                      )}
                    </td>
                    </>}
                    <td data-field="Select" style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        disabled={r.readOnlyActivity}
                        checked={!!selected[k]}
                        onChange={(e) => setSelected({ ...selected, [k]: e.target.checked })}
                      />
                    </td>
                  </tr>
                );
              })}
              {!visibleRows.length && (
                <tr>
                  <td colSpan={compactTable ? 11 : 13} className="text-center" style={{ padding: 16 }}>
                    {loading ? 'Loading records...' : 'No records Found'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
