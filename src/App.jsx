
import { useEffect, useState } from 'react'
import Auth from './Auth'
import { supabase } from './supabase'
import './App.css'

const today = () => new Date().toISOString().slice(0, 10)

const initialPlan = {
  title: '',
  start_date: today(),
  end_date: today(),
  priority: 'medium',
  success_criteria: '',
  expected_minutes: 60,
  improvement: '',
}

const priorityLabels = {
  low: '낮음',
  medium: '보통',
  high: '높음',
}

function App() {
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })

    return () => subscription.unsubscribe()
  }, [])

  const [plan, setPlan] = useState(null)
  const [plans, setPlans] = useState([])
  const [tasks, setTasks] = useState([])
  const [revisions, setRevisions] = useState([])
  const [summary, setSummary] = useState(null)
  const [evidence, setEvidence] = useState([])
  const [form, setForm] = useState(initialPlan)
  const [taskForm, setTaskForm] = useState({
    title: '',
    due_date: today(),
    priority: 'medium',
    expected_minutes: 30,
    tags: '',
  })
  const [editingPlan, setEditingPlan] = useState(false)
  const [editingTask, setEditingTask] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('due_date')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [activeEvidence, setActiveEvidence] = useState('')

  useEffect(() => {
    if (session?.user) {
      loadPlans()
    }
  }, [session])

  async function loadPlans() {
    setLoading(true)
    const { data, error } = await supabase
      .from('t06_plans')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      setMessage(`계획 조회 실패: ${error.message}`)
      setLoading(false)
      return
    }

    setPlans(data || [])

    if (data?.length) {
      await selectPlan(data[0])
    } else {
      setPlan(null)
      setTasks([])
      setSummary(null)
    }

    setLoading(false)
  }

  async function selectPlan(selected) {
    setPlan(selected)
    setForm({
      title: selected.title,
      start_date: selected.start_date,
      end_date: selected.end_date,
      priority: selected.priority,
      success_criteria: selected.success_criteria,
      expected_minutes: selected.expected_minutes,
      improvement: selected.improvement || '',
    })

    await Promise.all([
      loadTasks(selected.id),
      loadRevisions(selected.id),
      loadSummary(selected.id),
      loadEvidence(selected.id),
    ])
  }

  async function loadTasks(planId) {
    const { data, error } = await supabase
      .from('t06_tasks')
      .select('*')
      .eq('plan_id', planId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })

    if (error) {
      setMessage(`할 일 조회 실패: ${error.message}`)
      return
    }
    setTasks(data || [])
  }

  async function loadRevisions(planId) {
    const { data, error } = await supabase
      .from('t06_plan_revisions')
      .select('*')
      .eq('plan_id', planId)
      .order('created_at', { ascending: false })

    if (!error) setRevisions(data || [])
  }

  async function loadSummary(planId) {
    const { data, error } = await supabase
      .from('t06_reflection_summary')
      .select('*')
      .eq('plan_id', planId)
      .maybeSingle()

    if (error) {
      setMessage(`회고 집계 조회 실패: ${error.message}`)
      return
    }
    setSummary(data)
  }

  async function loadEvidence(planId) {
    const { data, error } = await supabase
      .from('t06_reflection_evidence')
      .select('*')
      .eq('plan_id', planId)
      .order('due_date', { ascending: true })

    if (!error) setEvidence(data || [])
  }

  async function savePlan(event) {
    event.preventDefault()

    const payload = {
      ...form,
      expected_minutes: Number(form.expected_minutes),
    }

    if (!payload.title.trim() || !payload.success_criteria.trim()) {
      setMessage('계획 제목과 성공 기준을 입력해 주세요.')
      return
    }

    if (payload.end_date < payload.start_date) {
      setMessage('종료일은 시작일보다 빠를 수 없습니다.')
      return
    }

    if (plan && editingPlan) {
      const { data, error } = await supabase
        .from('t06_plans')
        .update(payload)
        .eq('id', plan.id)
        .select()
        .single()

      if (error) {
        setMessage(`계획 수정 실패: ${error.message}`)
        return
      }

      setMessage('계획을 수정했어요. 이전 버전도 보존됩니다.')
      await selectPlan(data)
    } else {
      const { data, error } = await supabase
        .from('t06_plans')
        .insert(payload)
        .select()
        .single()

      if (error) {
        setMessage(`계획 등록 실패: ${error.message}`)
        return
      }

      setMessage('새 계획을 등록했어요.')
      await loadPlans()
      await selectPlan(data)
    }

    setEditingPlan(false)
    await loadPlans()
  }

  function startNewPlan() {
    setPlan(null)
    setForm(initialPlan)
    setEditingPlan(false)
    setTasks([])
    setSummary(null)
    setRevisions([])
  }

  async function saveTask(event) {
    event.preventDefault()
    if (!plan) {
      setMessage('먼저 계획을 등록해 주세요.')
      return
    }
    if (!taskForm.title.trim()) {
      setMessage('할 일 제목을 입력해 주세요.')
      return
    }

    const payload = {
      plan_id: plan.id,
      title: taskForm.title.trim(),
      due_date: taskForm.due_date || null,
      priority: taskForm.priority,
      expected_minutes: Number(taskForm.expected_minutes),
      tags: taskForm.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    }

    let result
    if (editingTask) {
      result = await supabase
        .from('t06_tasks')
        .update(payload)
        .eq('id', editingTask)
    } else {
      result = await supabase.from('t06_tasks').insert(payload)
    }

    if (result.error) {
      setMessage(`할 일 저장 실패: ${result.error.message}`)
      return
    }

    setTaskForm({
      title: '',
      due_date: today(),
      priority: 'medium',
      expected_minutes: 30,
      tags: '',
    })
    setEditingTask(null)
    setMessage('할 일을 저장했어요.')
    await refreshPlan()
  }

  async function refreshPlan() {
    if (!plan) return
    await Promise.all([
      loadTasks(plan.id),
      loadSummary(plan.id),
      loadEvidence(plan.id),
    ])
  }

  async function updateTaskStatus(task, status) {
    const { error } = await supabase
      .from('t06_tasks')
      .update({ status })
      .eq('id', task.id)

    if (error) {
      setMessage(`상태 변경 실패: ${error.message}`)
      return
    }
    await refreshPlan()
  }

  async function deleteTask(task) {
    if (!window.confirm('이 할 일을 목록에서 삭제할까요? 실행 기록은 보존됩니다.')) return

    const { error } = await supabase
      .from('t06_tasks')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', task.id)

    if (error) {
      setMessage(`삭제 실패: ${error.message}`)
      return
    }
    setMessage('할 일을 삭제했어요.')
    await refreshPlan()
  }

  async function startExecution(task) {
    const { data: existing, error: checkError } = await supabase
      .from('t06_execution_records')
      .select('id')
      .eq('task_id', task.id)
      .is('ended_at', null)
      .limit(1)

    if (checkError) {
      setMessage(checkError.message)
      return
    }

    if (existing?.length) {
      setMessage('이미 진행 중인 실행 기록이 있어요.')
      return
    }

    const { error } = await supabase
      .from('t06_execution_records')
      .insert({
        task_id: task.id,
        started_at: new Date().toISOString(),
      })

    if (error) {
      if (error.code === '23505') {
        setMessage('이미 진행 중인 실행 기록이 있어요. 중복 실행은 허용되지 않습니다.')
      } else {
        setMessage(`실행 시작 실패: ${error.message}`)
      }
      return
    }

    await updateTaskStatus(task, 'in_progress')
    setMessage('실행을 시작했어요.')
    await refreshPlan()
  }


  async function finishExecution(task) {
    // 이미 완료된 작업은 다시 완료 처리하지 않음
    if (task.status === 'completed') {
      setMessage('이미 완료된 할 일입니다.')
      return
    }

    const { data: running, error: findError } = await supabase
      .from('t06_execution_records')
      .select('*')
      .eq('task_id', task.id)
      .is('ended_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (findError || !running) {
      setMessage('진행 중인 실행 기록이 없습니다.')
      return
    }

    const reason = window.prompt(
      '진행 중 막힌 이유가 있다면 입력해 주세요. 없으면 비워두세요.'
    )

    // 실행 종료 시각 기록
    const { error } = await supabase
      .from('t06_execution_records')
      .update({
        ended_at: new Date().toISOString(),
        blockage_reason: reason?.trim() || null,
      })
      .eq('id', running.id)
      .is('ended_at', null)

    if (error) {
      setMessage(`실행 종료 실패: ${error.message}`)
      return
    }

    const completed = window.confirm('이 할 일을 완료했나요?')

    const { data: updated, error: statusError } = await supabase
      .from('t06_tasks')
      .update({
        status: completed ? 'completed' : 'pending',
      })
      .eq('id', task.id)
      .neq('status', 'completed')
      .select('id')

    if (statusError) {
      setMessage(`완료 상태 저장 실패: ${statusError.message}`)
      return
    }

    if (!updated?.length) {
      setMessage('이미 완료된 할 일입니다.')
      await refreshPlan()
      return
    }

    setMessage(
      completed
        ? '할 일을 완료 처리했어요.'
        : '실행 기록을 저장했어요. 할 일은 대기 상태입니다.'
    )

    await refreshPlan()
  }

  async function exportCSV() {
    if (!plan) {
      setMessage('내보낼 계획이 없습니다.')
      return
    }

    const { data, error } = await supabase
      .from('t06_reflection_evidence')
      .select('*')
      .eq('plan_id', plan.id)

    if (error) {
      setMessage(`내보내기 실패: ${error.message}`)
      return
    }

    const headers = [
      '계획 제목',
      '할 일',
      '상태',
      '마감일',
      '예상 시간(분)',
      '실행 시작',
      '실행 종료',
      '실제 시간(분)',
      '막힌 이유',
    ]

    const rows = (data || []).map((item) => [
      plan.title,
      item.task_title,
      item.status,
      item.due_date || '',
      item.expected_minutes,
      item.started_at || '',
      item.ended_at || '',
      item.actual_minutes ?? '',
      item.blockage_reason || '',
    ])

    const escapeCSV = (value) =>
      `"${String(value ?? '').replace(/"/g, '""')}"`

    const csv = [
      headers.map(escapeCSV).join(','),
      ...rows.map((row) => row.map(escapeCSV).join(',')),
    ].join('\r\n')

    const blob = new Blob(
      ['\uFEFF' + csv],
      { type: 'text/csv;charset=utf-8;' }
    )

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'T06-Plan-Do-See-records.csv'
    link.click()
    URL.revokeObjectURL(url)

    setMessage('CSV 파일을 내보냈어요.')
  }

  const filteredTasks = tasks
    .filter((task) => task.title.toLowerCase().includes(search.toLowerCase()))
    .filter((task) => filter === 'all' || task.status === filter)
    .sort((a, b) => {
      if (sort === 'priority') {
        return ['high', 'medium', 'low'].indexOf(a.priority) -
          ['high', 'medium', 'low'].indexOf(b.priority)
      }
      return (a.due_date || '').localeCompare(b.due_date || '')
    })

  function showEvidence(type) {
    setActiveEvidence(type)
    document.getElementById('evidence')?.scrollIntoView({ behavior: 'smooth' })
  }

  if (authLoading) {
    return <main className="app-shell"><p>인증 상태 확인 중...</p></main>
  }

  if (!session) {
    return <Auth />
  }

  if (loading) {
    return <main className="app-shell"><p>데이터를 불러오는 중...</p></main>
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">PERSONAL GROWTH JOURNAL</p>
          <h1>Plan · Do · See</h1>
          <p className="subtitle">계획하고, 실행하고, 돌아보며 다음 계획을 만듭니다.</p>
        </div>

        <button
          type="button"
          className="secondary-button"
          onClick={async () => {
            const { error } = await supabase.auth.signOut()
            if (error) setMessage(`로그아웃 실패: ${error.message}`)
          }}
        >
          로그아웃
        </button>
      </header>

      {message && (
        <div className="notice" role="status">
          {message}
          <button type="button" onClick={() => setMessage('')}>닫기</button>
        </div>
      )}

      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">01 · PLAN</p>
            <h2>나의 계획</h2>
          </div>
          <button type="button" className="secondary-button" onClick={startNewPlan}>
            새 계획
          </button>
        </div>

        {plans.length > 0 && (
          <label className="field">
            기존 계획 선택
            <select
              value={plan?.id || ''}
              onChange={(event) => {
                const selected = plans.find((item) => item.id === event.target.value)
                if (selected) selectPlan(selected)
              }}
            >
              {plans.map((item) => (
                <option key={item.id} value={item.id}>{item.title}</option>
              ))}
            </select>
          </label>
        )}

        <form onSubmit={savePlan} className="form-grid">
          <label className="field full">
            계획 제목
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="예: 정보처리기사 실기 공부" />
          </label>
          <label className="field">
            시작일
            <input type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
          </label>
          <label className="field">
            종료일
            <input type="date" required value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
          </label>
          <label className="field">
            우선순위
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field">
            예상 시간 (분)
            <input type="number" min="1" required value={form.expected_minutes} onChange={(e) => setForm({ ...form, expected_minutes: e.target.value })} />
          </label>
          <label className="field full">
            성공 기준
            <textarea required value={form.success_criteria} onChange={(e) => setForm({ ...form, success_criteria: e.target.value })} placeholder="무엇을 달성하면 성공인가요?" />
          </label>
          <div className="form-actions full">
            <button className="primary-button" type="submit">{plan && editingPlan ? '수정 저장' : '계획 등록'}</button>
            {plan && !editingPlan && (
              <button type="button" className="secondary-button" onClick={() => setEditingPlan(true)}>계획 수정</button>
            )}
            {editingPlan && (
              <button type="button" className="secondary-button" onClick={() => {
                setEditingPlan(false)
                selectPlan(plan)
              }}>수정 취소</button>
            )}
          </div>
        </form>

        {revisions.length > 0 && (
          <details className="history">
            <summary>계획 수정 이력 ({revisions.length})</summary>
            {revisions.map((revision) => (
              <article key={revision.id} className="history-item">
                <p>{new Date(revision.created_at).toLocaleString('ko-KR')}</p>
                <strong>이전 계획</strong>
                <pre>{JSON.stringify(revision.previous_data, null, 2)}</pre>
                <strong>수정된 계획</strong>
                <pre>{JSON.stringify(revision.revised_data, null, 2)}</pre>
              </article>
            ))}
          </details>
        )}
      </section>

      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">02 · DO</p>
            <h2>실행할 일</h2>
            <p className="muted">계획에 연결된 실제 할 일을 등록하고 진행 상황을 기록합니다.</p>
          </div>
          <span className="count-label">{tasks.length}개 등록</span>
        </div>

        <form onSubmit={saveTask} className="form-grid">
          <label className="field full">
            할 일
            <input required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="실제로 할 일을 입력하세요." />
          </label>
          <label className="field">
            마감일
            <input type="date" value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
          </label>
          <label className="field">
            우선순위
            <select value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
              {Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field">
            예상 시간 (분)
            <input type="number" min="1" value={taskForm.expected_minutes} onChange={(e) => setTaskForm({ ...taskForm, expected_minutes: e.target.value })} />
          </label>
          <label className="field">
            태그 (쉼표로 구분)
            <input value={taskForm.tags} onChange={(e) => setTaskForm({ ...taskForm, tags: e.target.value })} placeholder="공부, 복습" />
          </label>
          <div className="form-actions full">
            <button type="submit" className="primary-button">{editingTask ? '할 일 수정' : '할 일 추가'}</button>
            {editingTask && <button type="button" className="secondary-button" onClick={() => setEditingTask(null)}>취소</button>}
          </div>
        </form>

        <div className="toolbar">
          <input aria-label="할 일 검색" placeholder="할 일 검색" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="상태 필터" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">전체 상태</option>
            <option value="pending">대기</option>
            <option value="in_progress">진행 중</option>
            <option value="completed">완료</option>
          </select>
          <select aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="due_date">마감일순</option>
            <option value="priority">우선순위순</option>
          </select>
        </div>

        <div className="task-list">
          {filteredTasks.map((task) => (
            <article className="task-card" key={task.id}>
              <div className="task-info">
                <strong>{task.title}</strong>
                <p>{task.due_date || '마감일 없음'} · {priorityLabels[task.priority]} · 예상 {task.expected_minutes}분</p>
                {task.tags?.length > 0 && <p className="tags">{task.tags.join(' · ')}</p>}
                <span className={`status status-${task.status}`}>
                  {task.status === 'completed' ? '완료' : task.status === 'in_progress' ? '진행 중' : '대기'}
                </span>
              </div>
              <div className="task-actions">
                {task.status !== 'in_progress' && task.status !== 'completed' && (
                  <button type="button" onClick={() => startExecution(task)}>실행 시작</button>
                )}
                {task.status === 'in_progress' && (
                  <button type="button" onClick={() => finishExecution(task)}>실행 종료</button>
                )}
                <button type="button" onClick={() => {
                  setEditingTask(task.id)
                  setTaskForm({
                    title: task.title,
                    due_date: task.due_date || '',
                    priority: task.priority,
                    expected_minutes: task.expected_minutes,
                    tags: (task.tags || []).join(', '),
                  })
                }}>수정</button>
                <button type="button" className="danger-button" onClick={() => deleteTask(task)}>삭제</button>
              </div>
            </article>
          ))}
          {filteredTasks.length === 0 && <p className="empty">등록된 할 일이 없습니다.</p>}
        </div>
      </section>

      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">03 · SEE</p>
            <h2>회고와 다음 계획</h2>
            <p className="muted">실제 할 일과 실행 기록을 기준으로 집계합니다.</p>
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={refreshPlan}
            >
              새로고침
            </button>

            <button
              type="button"
              className="primary-button"
              onClick={exportCSV}
            >
              CSV 내보내기
            </button>
          </div>
        </div>

        {summary ? (
          <>
            <div className="metric-grid">
              <button type="button" className="metric" onClick={() => showEvidence('planned')}>
                <span>계획한 일</span><strong>{summary.planned_count}</strong>
              </button>
              <button type="button" className="metric" onClick={() => showEvidence('completed')}>
                <span>완료한 일</span><strong>{summary.completed_count}</strong>
              </button>
              <button type="button" className="metric" onClick={() => showEvidence('delayed')}>
                <span>지연된 일</span><strong>{summary.delayed_count}</strong>
              </button>
              <button type="button" className="metric" onClick={() => showEvidence('blocked')}>
                <span>막힌 일</span><strong>{summary.blocked_count}</strong>
              </button>
            </div>
            <div className="time-comparison">
              <div><span>예상 시간</span><strong>{summary.expected_minutes}분</strong></div>
              <div><span>실제 시간</span><strong>{summary.actual_minutes}분</strong></div>
            </div>
          </>
        ) : (
          <p className="empty">계획과 할 일을 등록하면 회고 집계가 표시됩니다.</p>
        )}

        <label className="field">
          다음 계획에 반영할 개선점
          <textarea
            value={form.improvement}
            onChange={(e) => setForm({ ...form, improvement: e.target.value })}
            placeholder="이번 실행에서 배운 점과 다음 계획에서 바꿀 점을 적어보세요."
          />
        </label>
        <button type="button" className="primary-button" disabled={!plan} onClick={async () => {
          const { error } = await supabase
            .from('t06_plans')
            .update({ improvement: form.improvement })
            .eq('id', plan.id)
          if (error) setMessage(error.message)
          else setMessage('개선점을 저장했어요.')
        }}>개선점 저장</button>

        <div id="evidence" className="evidence-section">
          <h3>근거 기록</h3>
          {activeEvidence && <p className="muted">선택한 항목: {activeEvidence === 'planned' ? '계획한 일' : activeEvidence === 'completed' ? '완료한 일' : activeEvidence === 'delayed' ? '지연된 일' : '막힌 일'}</p>}
          {evidence.filter((item) => {
            if (!activeEvidence || activeEvidence === 'planned') return true
            if (activeEvidence === 'completed') return item.status === 'completed'
            if (activeEvidence === 'delayed') return item.status !== 'completed' && item.due_date && item.due_date < today()
            if (activeEvidence === 'blocked') return Boolean(item.blockage_reason?.trim())
            return true
          }).map((item) => (
            <article className="evidence-item" key={`${item.task_id}-${item.execution_record_id || 'none'}`}>
              <strong>{item.task_title}</strong>
              <p>상태: {item.status} · 마감일: {item.due_date || '없음'}</p>
              {item.started_at && <p>시작: {new Date(item.started_at).toLocaleString('ko-KR')}</p>}
              {item.ended_at && <p>종료: {new Date(item.ended_at).toLocaleString('ko-KR')}</p>}
              {item.actual_minutes != null && <p>실제 소요: {item.actual_minutes}분</p>}
              {item.blockage_reason && <p>막힌 이유: {item.blockage_reason}</p>}
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}

export default App
