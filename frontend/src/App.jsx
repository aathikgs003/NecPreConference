import { HashRouter, Route, Routes } from 'react-router-dom';
import { ConferenceProvider } from './context/ConferenceContext'; 
import './index.css';

import Layout from './components/Layout'; 
import Home from './pages/Home';
import Login from './pages/Login';
import Signup from './pages/Signup';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import AllTracks from './pages/AllTracks'; 
import Checkout from './pages/Checkout';
import Payment from './components/Registration/Payment';
import UserDetails from './components/Registration/UserDetails';
import AdminLogin from './pages/AdminLogin';
import AdminDashboard from './pages/AdminDashboard';
import AdminRoute from './components/AdminRoute';

import SpotlightedEvents from './components/SpotlightedEvents'; 
import Developers from './components/Developers';
import Contact from './pages/Contact';
import Profile from './pages/Profile';
import PaymentSuccess from './pages/PaymentSuccess';

function App() {
  return (
    <ConferenceProvider>
      <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/admin" element={<AdminLogin />} />
          <Route path="/admin/dashboard" element={<AdminRoute><AdminDashboard /></AdminRoute>} />

          <Route path="/*" element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="login" element={<Login />} />
            <Route path="signup" element={<Signup />} />
            <Route path="forgot-password" element={<ForgotPassword />} />
            <Route path="reset-password" element={<ResetPassword />} />
            <Route path="dashboard" element={<AllTracks />} />
            <Route path="profile" element={<Profile />} />
            <Route path="tracks" element={<AllTracks />} />
            <Route path="checkout" element={<Checkout />} />
            <Route path="registration/userdetail" element={<UserDetails />} />
            <Route path="registration/payment" element={<Payment />} />
            <Route path="payment-success" element={<PaymentSuccess />} />
            <Route path="keynotes" element={<SpotlightedEvents />} />
            <Route path="contact" element={<Contact />} />
            <Route path="developers" element={<Developers />} />
            <Route path="*" element={<Home />} />
          </Route>
        </Routes>
      </HashRouter>
    </ConferenceProvider>
  );
}

export default App;
