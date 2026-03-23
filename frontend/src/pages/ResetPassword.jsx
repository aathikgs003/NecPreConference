import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
} from 'lucide-react';
import Particle from '../components/Particle';

const AUTH_API_BASE = 'https://nec.edu.in/preconf/auth';

const ResetPassword = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(true);
  const [isTokenValid, setIsTokenValid] = useState(false);
  const [isResetDone, setIsResetDone] = useState(false);

  useEffect(() => {
    const verifyToken = async () => {
      if (!token) {
        setError('This reset link is missing or invalid.');
        setIsTokenValid(false);
        setVerifying(false);
        return;
      }

      try {
        await axios.post(`${AUTH_API_BASE}/verify-reset-token`, { token });
        setIsTokenValid(true);
      } catch (err) {
        setError(err.response?.data?.message || 'This reset link is invalid or has expired.');
        setIsTokenValid(false);
      } finally {
        setVerifying(false);
      }
    };

    verifyToken();
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');
    setMessage('');

    try {
      const { data } = await axios.post(`${AUTH_API_BASE}/reset-password`, {
        token,
        password,
      });

      setIsResetDone(true);
      setMessage(
        data?.message || 'Password reset successful. Please log in with your new password.'
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to reset password right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0f0518] relative overflow-hidden font-['Orbitron']">
      <div className="absolute inset-0 z-0 pointer-events-none">
        <Particle />
      </div>

      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-purple-600/20 rounded-full blur-[100px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-pink-600/20 rounded-full blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5 }}
        className="relative z-10 w-full max-w-[460px] px-4"
      >
        <div className="bg-[#1a0b2e]/80 backdrop-blur-xl border border-purple-500/30 p-8 rounded-3xl shadow-[0_0_40px_rgba(139,92,246,0.15)]">
          <button
            onClick={() => navigate('/login')}
            className="mb-6 flex items-center gap-2 text-purple-400 hover:text-white text-sm transition-colors font-space-grotesk"
          >
            <ArrowLeft size={16} /> Back to Login
          </button>

          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-gradient-to-br from-purple-600 to-pink-600 rounded-full flex items-center justify-center mx-auto mb-4 shadow-lg shadow-purple-500/30">
              <KeyRound className="text-white w-8 h-8" />
            </div>
            <h2 className="text-3xl font-bold text-white mb-2 tracking-wider">Reset Password</h2>
            <p className="text-purple-300 text-sm font-space-grotesk tracking-wide">
              Choose a new password for your account.
            </p>
          </div>

          {verifying ? (
            <div className="py-8 text-center text-purple-200 font-space-grotesk flex flex-col items-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-pink-400" />
              Verifying your reset link...
            </div>
          ) : isResetDone ? (
            <div className="space-y-6">
              <div className="p-4 rounded-2xl border border-green-500/30 bg-green-500/10 text-green-200 font-space-grotesk">
                <div className="flex items-center justify-center gap-2 font-semibold mb-2">
                  <CheckCircle2 size={18} /> Password Updated
                </div>
                <p className="text-sm leading-relaxed text-center">{message}</p>
              </div>

              <Link
                to="/login"
                className="w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 hover:shadow-[0_0_20px_rgba(236,72,153,0.5)] transition-all"
              >
                Continue to Login <ArrowRight size={18} />
              </Link>
            </div>
          ) : (
            <>
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-6 p-3 bg-red-500/10 border border-red-500/50 rounded-lg text-red-300 text-center text-sm font-space-grotesk flex items-center justify-center gap-2"
                >
                  <AlertCircle size={16} /> {error}
                </motion.div>
              )}

              {isTokenValid ? (
                <form onSubmit={handleSubmit} className="space-y-5 font-space-grotesk">
                  <div className="relative group">
                    <Lock className="absolute left-3 top-3.5 text-purple-400 w-5 h-5 group-focus-within:text-pink-400 transition-colors pointer-events-none" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="New Password"
                      className="w-full bg-[#0f0518] border border-purple-800 rounded-xl py-3 pl-10 pr-4 text-white focus:border-pink-500 focus:outline-none transition-all placeholder:text-gray-600"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError('');
                      }}
                    />
                  </div>

                  <div className="relative group">
                    <Lock className="absolute left-3 top-3.5 text-purple-400 w-5 h-5 group-focus-within:text-pink-400 transition-colors pointer-events-none" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="Confirm New Password"
                      className="w-full bg-[#0f0518] border border-purple-800 rounded-xl py-3 pl-10 pr-4 text-white focus:border-pink-500 focus:outline-none transition-all placeholder:text-gray-600"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (error) setError('');
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full mt-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold py-4 rounded-xl hover:shadow-[0_0_20px_rgba(236,72,153,0.5)] transform hover:scale-[1.02] transition-all duration-300 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {loading ? 'Updating Password...' : 'Reset Password'}
                    {!loading && <ArrowRight size={20} />}
                  </button>
                </form>
              ) : (
                <div className="space-y-4 font-space-grotesk">
                  <Link
                    to="/forgot-password"
                    className="w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 hover:shadow-[0_0_20px_rgba(236,72,153,0.5)] transition-all"
                  >
                    Request a New Link <ArrowRight size={18} />
                  </Link>
                </div>
              )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default ResetPassword;
