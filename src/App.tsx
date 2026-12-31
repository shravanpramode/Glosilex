/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { Landing } from './pages/Landing';
import { Ask } from './pages/Ask';
import { Classify } from './pages/Classify';
import { Icp } from './pages/Icp';
import { Contracts } from './pages/Contracts';
import { Report } from './pages/Report';
import { hasDatabase } from './utils/session';
import { ensureSession } from './services/supabase';

export default function App() {
  useEffect(() => {
    // Start the anonymous database session early, so the first tool the visitor
    // opens can save its result. If this fails the tools still work; only saving does not.
    if (hasDatabase()) void ensureSession();
  }, []);

  return (
    <Router>
      <div className="flex flex-col min-h-screen font-sans bg-slate-50 text-slate-900">
        <Header />
        
        <main className="flex-grow">
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/ask" element={<Ask />} />
            <Route path="/classify" element={<Classify />} />
            <Route path="/icp" element={<Icp />} />
            <Route path="/contracts" element={<Contracts />} />
            <Route path="/report" element={<Report />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>

        <Footer />
      </div>
    </Router>
  );
}
