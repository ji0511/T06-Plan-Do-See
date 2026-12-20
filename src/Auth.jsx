
import { useState } from 'react'
import { supabase } from './supabase'

export default function Auth() {
    const [mode, setMode] = useState('login')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [message, setMessage] = useState('')
    const [loading, setLoading] = useState(false)

    async function handleSubmit(event) {
        event.preventDefault()
        setMessage('')
        setLoading(true)

        try {
            if (mode === 'signup') {
                const { data, error } = await supabase.auth.signUp({
                    email: email.trim(),
                    password,
                })

                if (error) throw error

                setMessage(
                    data.session
                        ? '회원가입이 완료되었습니다.'
                        : '인증 메일을 확인하고 이메일 인증을 완료해 주세요.'
                )
            } else {
                const { error } = await supabase.auth.signInWithPassword({
                    email: email.trim(),
                    password,
                })

                if (error) throw error
                setMessage('로그인되었습니다.')
            }
        } catch (error) {
            setMessage(`요청 실패: ${error.message}`)
        } finally {
            setLoading(false)
        }
    }

    return (
        <main className="auth-page">
            <section className="auth-card">
                <h1>Plan · Do · See</h1>
                <p>회원 인증 및 세션 관리</p>

                <div className="auth-tabs">
                    <button
                        type="button"
                        onClick={() => {
                            setMode('login')
                            setMessage('')
                        }}
                        aria-pressed={mode === 'login'}
                    >
                        로그인
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setMode('signup')
                            setMessage('')
                        }}
                        aria-pressed={mode === 'signup'}
                    >
                        회원가입
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <label htmlFor="auth-email">이메일</label>
                    <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                    />

                    <label htmlFor="auth-password">비밀번호</label>
                    <input
                        id="auth-password"
                        type="password"
                        autoComplete={
                            mode === 'login' ? 'current-password' : 'new-password'
                        }
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        minLength={8}
                        required
                    />

                    <button type="submit" disabled={loading}>
                        {loading
                            ? '처리 중...'
                            : mode === 'login'
                                ? '로그인'
                                : '회원가입'}
                    </button>
                </form>

                {message && <p role="status">{message}</p>}
            </section>
        </main>
    )
}
