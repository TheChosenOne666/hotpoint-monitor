import React, { useEffect, useState } from 'react'
import io from 'socket.io-client'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000'
const socket = io(API_URL)

export default function App() {
  const [keywords, setKeywords] = useState([])
  const [value, setValue] = useState('')
  const [notifications, setNotifications] = useState([])
  const [pending, setPending] = useState([])
  const [mailOpen, setMailOpen] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [stats, setStats] = useState({ total: 0, today: 0, urgent: 0, keywords: 0 })

  useEffect(() => {
    fetch(`${API_URL}/api/keywords`).then(r => r.json()).then(setKeywords).catch(()=>{})
    fetchDashboard()
    socket.on('hotspot', (msg) => {
      setNotifications(n => [msg, ...n].slice(0, 50))
      // browser notification
      if (Notification.permission === 'granted') {
        new Notification(msg.title || 'Hotspot', { body: msg.summary || '', data: msg })
      }
    })
    return () => socket.off('hotspot')
  }, [])

  useEffect(() => { if (Notification.permission !== 'granted') Notification.requestPermission() }, [])

  const filteredNotifications = notifications.filter(n => {
    if (!searchQuery) return true
    const q = searchQuery.trim().toLowerCase()
    return (n.title || '').toLowerCase().includes(q) || (n.summary || '').toLowerCase().includes(q) || (n.source || '').toLowerCase().includes(q) || (n.keyword || '').toLowerCase().includes(q)
  })

  function renderHighlighted(text) {
    if (!searchQuery) return text
    const q = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(${q})`, 'ig')
    const parts = String(text || '').split(re)
    return parts.map((part, idx) => re.test(part) ? <span key={idx} className="match">{part}</span> : <span key={idx}>{part}</span>)
  }

  async function addKeyword(e) {
    e.preventDefault()
    if (!value) return
    const res = await fetch(`${API_URL}/api/keywords`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword: value }) })
    const json = await res.json()
    setKeywords([json, ...keywords])
    setValue('')
    fetchDashboard()
  }

  async function fetchDashboard() {
    try {
      const res = await fetch(`${API_URL}/api/dashboard`)
      const j = await res.json()
      setStats(j)
    } catch (e) { }
  }

  async function scanNow() {
    try {
      setScanning(true)
      const res = await fetch(`${API_URL}/api/scan`, { method: 'POST' })
      if (res.ok) {
        // refresh dashboard after scan finished
        fetchDashboard()
      }
    } catch (e) {
      console.error('scan error', e)
    } finally {
      setScanning(false)
    }
  }

  async function deleteKeyword(id) {
    if (!confirm('确认删除此关键词及历史记录？')) return;
    try {
      const res = await fetch(`${API_URL}/api/keywords/${id}`, { method: 'DELETE' });
      if (res.ok) setKeywords(ks => ks.filter(k => k.id !== id));
      fetchDashboard();
    } catch (e) { console.error('删除关键词失败', e); }
  }

  // email send removed from dropdown UI per request

  return (
    <div className="app">
      <div className="dotted-glow-bg" aria-hidden="true" />
      <div className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 2L19 8.5V15.5L12 22L5 15.5V8.5L12 2Z" fill="white" opacity="0.12"/>
              <path d="M12 6L17 10.5V13.5L12 17L7 13.5V10.5L12 6Z" fill="white" opacity="0.18"/>
            </svg>
          </div>
          <div>
            <h1>Hotpoint Monitor</h1>
            <p>实时捕捉 AI 热点 — 多源、AI 甄别、即时通知</p>
          </div>
        </div>

        <div className="stats" role="status" aria-label="site statistics">
          <div className="stat"><div className="num">{stats.total}</div><div className="muted">总热点</div></div>
          <div className="stat"><div className="num">{stats.today}</div><div className="muted">今日新增</div></div>
          <div className="stat"><div className="num urgent">{stats.urgent}</div><div className="muted">紧急热点</div></div>
          <div className="stat"><div className="num">{stats.keywords}</div><div className="muted">监控关键词</div></div>
          <button
            className={`btn btn-primary ${scanning ? 'loading' : ''}`}
            onClick={scanNow}
            disabled={scanning}
            aria-busy={scanning}
          >{scanning ? '检查中…' : '立即检查'}</button>
          <div className="mail-wrap">
            <button className="btn mail-btn" aria-label="邮件通知" onClick={()=>setMailOpen(v=>!v)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 8.5V17a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M21 7l-9 6L3 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              {notifications.length>0 && <span className="badge">{notifications.length}</span>}
            </button>
            {mailOpen && (
              <div className="mail-dropdown" role="dialog" aria-label="通知邮件">
                <div className="mail-list">
                  {notifications.length===0 && <div className="muted">暂无通知</div>}
                  {notifications.slice(0,10).map((m,i)=> (
                    <div key={i} className="mail-item">
                      <div className="mail-title">{m.title}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <main>
        <section className="panel">
          <form onSubmit={addKeyword} className="keyword-form" role="search" aria-label="添加监控关键词">
            <input value={value} onChange={e => setValue(e.target.value)} placeholder="输入关键词，例如：AI 编程 技术" aria-label="关键词输入" />
            <button className="btn btn-primary">添加监控</button>
          </form>

          <div className="keywords" aria-live="polite">
            {keywords.map(k => (
              <div key={k.id} className="chip" role="listitem">
                <span style={{marginRight:8}}>{k.keyword}</span>
                <button aria-label={`删除 ${k.keyword}`} title="删除" onClick={()=>deleteKeyword(k.id)} className="btn btn-ghost">删除</button>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <h2 style={{margin:0}}>实时热点</h2>
            <div style={{display:'flex',gap:8,alignItems:'center'}}>
              <input className="search-input" placeholder="搜索热点（标题/摘要/来源/关键词）" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} />
              <div className="muted">匹配: {filteredNotifications.length}</div>
            </div>
          </div>
          <div className="list">
            {filteredNotifications.map((n, i) => (
              <article key={i} className="item" aria-labelledby={`title-${i}`}>
                <div className="left">
                  <div className="source">{renderHighlighted(n.source)}</div>
                  <a id={`title-${i}`} className="title" href={n.url} target="_blank" rel="noreferrer">{renderHighlighted(n.title)}</a>
                </div>
                <div className="right">
                  <div className="score">{(n.score||0).toFixed(2)}</div>
                  <p className="summary">{renderHighlighted(n.summary)}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* pending items removed: real-time-only workflow */}
      </main>

      <footer className="footer">Powered by OpenRouter · 多源抓取 · AI 甄别</footer>
    </div>
  )
}
