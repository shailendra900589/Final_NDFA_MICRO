import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { company, login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const userInputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Nirmaldhara Micro Foundation';
    document.body.className = 'lock-screen';
    userInputRef.current?.focus();
    return () => {
      document.body.className = '';
    };
  }, []);

  async function handleSubmit(e, btnClickedId = 'Button1') {
    e.preventDefault();
    setSubmitted(true);
    setErrorMsg('');

    if (!username.trim() || !password) {
      return;
    }

    setSubmitting(true);
    try {
      const res = await login({ username, password, btnClickedId });
      navigate(res.redirectTo || '/dashboard', { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Invalid User Name or Password!!!');
      userInputRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <style>{`
        .logo h3 {
          font-size: 23px;
          color: white;
          font-family: 'Roboto Condensed', sans-serif;
        }
        .input-icon > input {
          padding-left: 25px;
          padding-right: 6px;
          border: 1px solid #080808;
          font-size: 14px;
          height: 50px;
        }
        .col-lg-6 {
          width: 50%;
          float: left;
        }
        .imglogo {
          margin: 0 auto;
          padding: 30px;
          width: 200px;
        }
      `}</style>
      <form id="form1" autoComplete="off" onSubmit={(e) => handleSubmit(e, 'Button1')}>
        <div className="main-ls animated fadeIn">
          <div className="col-md-12 box-ls">
            <div className="col-md-12">
              <img className="img-responsive imglogo" src="/Images/logo.png" alt="Nirmaldhara Logo" />
            </div>

            <div className="logo" style={{ display: 'none' }}>
              <h3 style={{ fontFamily: "'Book Antiqua'", fontWeight: 800, display: 'none' }}>
                {String(company?.name || '').toUpperCase()}
              </h3>
              <h3 style={{ textAlign: 'center' }}>Nirmaldhara Micro Foundation</h3>
              <p style={{ textAlign: 'center', color: 'white', fontSize: '17px' }}>
                <i>Microfinance Association</i>
              </p>
            </div>

            <div className="col-md-12">
              {errorMsg && (
                <div className="alert alert-danger" role="alert" style={{ padding: '8px 12px', marginBottom: '12px' }}>
                  {errorMsg}
                </div>
              )}

              <div className="col-md-12 form-group">
                <span className="input-icon">
                  <input
                    ref={userInputRef}
                    id="txtuserid"
                    type="text"
                    className="form-control"
                    placeholder="Enter Username"
                    value={username}
                    onChange={(e) => { setUsername(e.target.value);  }}
                  />
                  <i className="fa fa-user"></i>
                  {submitted && !username.trim() && (
                    <span style={{ color: 'Red' }}>Please enter this value</span>
                  )}
                </span>
              </div>

              <div className="form-group col-md-12">
                <span className="input-icon">
                  <input
                    id="txtpass"
                    type="password"
                    className="form-control"
                    placeholder="Enter Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <i className="fa fa-lock"></i>
                  {submitted && !password && (
                    <span style={{ color: 'Red' }}>Please enter this value</span>
                  )}
                </span>
              </div>

              <div className="form-actions fm1">
                <div className="col-lg-12">
                  <button
                    id="Button1"
                    type="submit"
                    disabled={submitting}
                    className="btn b1 btn-green pull-left"
                  >
                    {submitting ? 'Signing In...' : 'Sign In'}
                  </button>
                </div>
                <div className="col-lg-12">
                  <button
                    id="Button2"
                    type="button"
                    className="btn b1 btn-green pull-left"
                    onClick={() => navigate('/website')}
                  >
                    Go To Website
                  </button>
                </div>
              </div>
            </div>

            <div className="copyright">
              <center>
                Copyright &copy; 2026 <span>{company?.name || 'Nirmaldhara Micro Foundation'}</span>. All Rights Reserved.
              </center>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}
