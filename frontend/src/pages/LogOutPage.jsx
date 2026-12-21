import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function LogOutPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    logout().finally(() => {
      if (active) {
        navigate('/login', { replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [logout, navigate]);

  return (
    <div style={{ padding: '40px', textAlign: 'center' }}>
      Signing out...
    </div>
  );
}
