import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { toReactRoute } from '../../utils/routes';
import { isHiddenNavRoute } from '../../components/MasterLayout';
import './AccountsPage.css';

function accountTitle(name) {
  const title = name.trim().replace(/reciept/ig,'Receipt').replace(/Profit And Loass/i,'Profit and Loss');
  const labels = {
    'cash receipt': 'Receipt Voucher',
    'cash payment': 'Payment Voucher',
    'cash receipt voucher report': 'Receipt Voucher Report',
    'cash payment voucher report': 'Payment Voucher Report',
  };
  return labels[title.toLowerCase()] || title;
}

const groups = [
  ['Account Setup','sitemap', /account (group|head)/i],
  ['Payments & Transfers','exchange', /^(?!.*report).*(receipt|payment|contra|transfer)/i],
  ['Voucher Reports','file-text-o', /voucher report|transfer report/i],
  ['Ledgers & Statements','bar-chart-o', /.*/],
];

export default function AccountsPage() {
  const {menu}=useAuth();
  const [query,setQuery]=useState('');
  const items=menu.filter(m=>/^accounts$/i.test(m.menu.trim())).flatMap(m=>m.children||[])
    .map(x=>({...x,to:toReactRoute(x.url),title:accountTitle(x.urlName)}))
    .filter(x=>!isHiddenNavRoute(x.to));
  const visible=items.filter(x=>(x.title+' '+x.urlName).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="acc-directory">
    <div className="acc-top">
      <div><h1>Accounts</h1><span aria-live="polite">{visible.length} of {items.length} options</span></div>
      <label><i className="fa fa-search" aria-hidden="true"/><input type="search" aria-label="Search accounts menu" placeholder="Search accounts, vouchers or reports" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    <div className="acc-groups">
      {groups.map(([title,icon],index)=>{
        const links=visible.filter(item=>groups.findIndex(g=>g[2].test(item.title))===index);
        return links.length>0 && <section key={title}>
          <h2><i className={'fa fa-'+icon} aria-hidden="true"/>{title}<small>{links.length}</small></h2>
          {links.map(item=><Link key={item.urlId} to={item.to}>{item.title}<i className="fa fa-arrow-right" aria-hidden="true"/></Link>)}
        </section>;
      })}
    </div>
    {!visible.length && <p role="status">{items.length?'No matching options. Clear your search to see all accounts links.':'No accounts options assigned.'}</p>}
  </div>;
}
