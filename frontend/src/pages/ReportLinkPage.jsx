import './ReportLinkPage.css';
import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const NON_AUDITOR_PANELS = [
  {
    id: 'disbursement',
    title: 'Disbursement & Loan Card',
    links: [
      { label: 'Disbursement Report', to: '/disbursement-det-report' },
      { label: 'Loan Card', to: '/loan-card' },
    ],
  },
  {
    id: 'recovery',
    title: 'Recovery Reports',
    links: [
      { label: 'Recovery Collection Report', to: '/recovery-coll-det-report' },
      { label: 'Recovery Summary Report', to: '/recovery-summary-report' },
    ],
  },
  {
    id: 'loan-servicing',
    title: 'Loan Servicing Reports',
    links: [
      { label: 'Loan Accounts Report', to: '/loan-account-report' },
      { label: 'Pending EMI Report', to: '/default-loan-account' },
      { label: 'Loan Expiry Report', to: '/loan-expiry-report' },
    ],
  },
  {
    id: 'mandates',
    title: 'Mandate Reports',
    links: [
      { label: 'Mandates Report', to: '/mandates-report' },
      { label: 'Current Mandates Report', to: '/mandates-on-date-report' },
      { label: 'Revoke Mandates Report', to: '/revoke-mandates-report' },
    ],
  },
  {
    id: 'settlement',
    title: 'Settlement Reports',
    links: [
      { label: 'Settlement Report', to: '/settled-report-news' },
    ],
  },
  {
    id: 'general',
    title: 'General Reports',
    links: [
      { label: 'Customer Report', to: '/member-report' },
      { label: 'Employee Report', to: '/employee-report' },
      { label: 'Collection & Demand Sheet', to: '/coll-dem-sheet' },
    ],
  },
];

const AUDITOR_PANEL = {
  id: 'DivAuditor',
  title: 'Auditor Report',
  links: [
    { label: 'Loan Balance Report', to: '/loan-balance-report' },
    { label: 'Disbursement Report', to: '/disbursement-det-report' },
    { label: 'Outstanding Report', to: '/auditor-outstanding' },
    { label: 'Customer Statement', to: '/customer-statement' },
  ],
};

export default function ReportLinkPage() {
  const { user } = useAuth();
  const isAuditor = String(user?.groupName || '').trim().toUpperCase() === 'AUDITOR';
  const panels = isAuditor ? [AUDITOR_PANEL] : NON_AUDITOR_PANELS;



  return (
    <section className="report-hub" aria-labelledby="report-directory-title">
      <h1 id="report-directory-title">
        <svg viewBox="0 0 800 64" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="ribbon"><stop stopColor="#62baff"/><stop offset="1" stopColor="#fff"/></linearGradient></defs>
          <path fill="#62caff" d="M240 64 Q694 60 777 0H800Q678 77 240 64"/>
          <path fill="url(#ribbon)" d="M423 58L549 0H773Q682 72 423 58"/>
          <path fill="#fff" d="M220 64 Q435 52 622 59Q724 65 800 46V64"/>
        </svg>
        <i className="fa fa-signal" aria-hidden="true"/> Reports
      </h1>
      <div className="report-cards">
        {panels.map((panel,i) => {
          const [tone,light,icon] = styles[i];
          return (
            <section key={panel.id} aria-labelledby={panel.id}
              className={isAuditor ? 'report-auditor' : 'report-panel'}
              style={{'--tone':tone,'--light':light}}>
              <h2 id={panel.id}><CategoryIcon name={icon}/>{panel.title}</h2>
              <nav aria-label={panel.title}>
                {panel.links.map(item => <Link key={item.to} to={item.to}>{item.label}</Link>)}
              </nav>
              {!isAuditor && <ReportArt index={i}/>}
            </section>
          );
        })}
      </div>
    </section>
  );
}

const styles = [
  ['#002f86','#008ef5','credit-card'],
  ['#00612d','#00a458','refresh'],
  ['#280c89','#6037ea','handshake-o'],
  ['#ed3904','#ff8900','calendar'],
  ['#00575d','#009a99','balance-scale'],
  ['#2c0987','#6133d1','file-text'],
];

function ReportArt({index}) {
  const ink='#082661', blue='url(#bars)', green='url(#growth)';
  const bars=[15,26,39,54].map((h,i)=>
    <rect key={h} x={14+i*20} y={86-h} width="14" height={h} rx="2" fill={blue}/>);
  return (
    <svg className="report-art" viewBox="0 0 100 100" aria-hidden="true" fill={ink}>
      {index===0 && <defs>
        <linearGradient id="bars" x2="0" y2="1"><stop stopColor="#008bff"/><stop offset="1" stopColor="#082e9d"/></linearGradient>
        <linearGradient id="growth" x2="0" y2="1"><stop stopColor="#05bd68"/><stop offset="1" stopColor="#036135"/></linearGradient>
        <linearGradient id="paper" x2=".5" y2="1"><stop stopColor="white"/><stop offset="1" stopColor="#dce8ff"/></linearGradient>
        <linearGradient id="gold" x2=".4" y2="1"><stop stopColor="#ffda49"/><stop offset="1" stopColor="#bf6900"/></linearGradient>
      </defs>}
      {(index===0||index===3) && <>
        <g transform="rotate(-6 50 50)">
          <rect x="13" y="6" width="66" height="85" rx="5" fill="url(#paper)" stroke={ink} strokeWidth="2"/>
          <text x="46" y="33" textAnchor="middle" fontWeight="900" fontSize={index?10:19}>{index?'MANDATE':'LOAN'}</text>
          <path d="M24 45H67M24 56H62M24 67H51" stroke="#8aa7e8" strokeWidth="5" strokeLinecap="round"/>
        </g>
        <circle cx="76" cy="73" r="20" fill={index?blue:green} stroke="white" strokeWidth="2"/>
        <path d="M66 73L73 80L86 66" fill="none" stroke="white" strokeWidth="5"/>
      </>}
      {index===1 && <>{bars}<path fill={green} d="M7 65Q42 52 68 19L60 14L86 7L82 32L75 25Q48 57 7 65"/></>}
      {index===2 && <>
        <rect x="6" y="14" width="71" height="70" rx="6" fill="url(#paper)" stroke={ink} strokeWidth="2"/>
        <rect x="6" y="14" width="71" height="18" rx="4" fill={blue}/>
        <path d="M22 8V20M61 8V20" stroke={ink} strokeWidth="7" strokeLinecap="round"/>
        {Array.from({length:9},(_,i)=><rect key={i} x={16+i%3*18} y={39+Math.floor(i/3)*14} width="10" height="9" rx="1" fill={blue}/>)}
        <circle cx="72" cy="70" r="23" fill="white" stroke={ink} strokeWidth="5"/>
        <path d="M72 55V70L83 75" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round"/>
      </>}
      {index===4 && <>
        <path d="M39 21L33 6L43 9L49 4L57 9L66 6L60 21Q93 58 66 68H32Q8 58 39 21Z" fill="url(#gold)" stroke="#663a08" strokeWidth="2"/>
        <path d="M38 21H61" stroke="#694314" strokeWidth="5"/>
        <text x="49" y="57" fill="white" textAnchor="middle" fontSize="33" fontWeight="bold">₹</text>
        <path d="M2 72L17 65L32 91L17 99ZM22 66Q36 56 51 67H62Q71 68 66 76H45L64 79L87 58Q98 55 96 65L71 89H35Z" stroke="white"/>
      </>}
      {index===5 && <>
        <path d="M40 70H60L63 88H76V94H24V88H37Z"/>
        <rect x="2" y="10" width="96" height="68" rx="6"/>
        <rect x="7" y="15" width="86" height="52" fill="url(#paper)"/>
        <circle cx="28" cy="40" r="17" fill={blue}/>
        <path d="M28 40V22A18 18 0 0 1 46 40Z" fill="#ff8900" stroke="white"/>
        <g transform="translate(43 5) scale(.55 .62)">{bars}</g>
      </>}
    </svg>
  );
}

function CategoryIcon({name}) {
  if(name==='handshake-o') return <svg viewBox="0 0 40 28" aria-hidden="true" fill="white">
    <path d="M0 14L7 2L12 5L5 17ZM40 14L33 2L28 5L35 17ZM13 6L18 5L12 12Q15 17 21 11L31 19L28 22L26 21L24 24L22 23L20 26L7 17ZM15 12L22 5L27 6L33 17L31 18L21 9Q17 14 15 12"/>
  </svg>
  if(name==='balance-scale') return <svg viewBox="0 0 36 28" aria-hidden="true" fill="none" stroke="white" strokeWidth="2">
    <path d="M18 1V26M8 26H28M2 5H34M8 5L2 18H14ZM28 5L22 18H34Z"/>
    <path fill="white" d="M2 18Q8 25 14 18M22 18Q28 25 34 18"/>
  </svg>
  return <i aria-hidden="true" className={'fa fa-'+name}/>
}

