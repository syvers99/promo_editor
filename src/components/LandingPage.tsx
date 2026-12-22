'use client';

import { useState, useCallback } from 'react';
import Header from '@/components/Header';
import Hero from '@/components/Hero';
import DetailOverlay from '@/components/DetailOverlay';
import ApplicationForm from '@/components/ApplicationForm';
import SuccessOverlay from '@/components/SuccessOverlay';
import Faq from '@/components/Faq';
import Footer from '@/components/Footer';

type OverlayState = 'none' | 'detail' | 'form' | 'success';

export default function LandingPage() {
  const [overlay, setOverlay] = useState<OverlayState>('none');

  const openForm = useCallback(() => setOverlay('form'), []);
  const openDetail = useCallback(() => setOverlay('detail'), []);
  const closeOverlay = useCallback(() => setOverlay('none'), []);
  const handleSuccess = useCallback(() => setOverlay('success'), []);

  return (
    <div className="min-h-screen bg-white">
      <Header onApply={openForm} />
      <main>
        <Hero onApply={openForm} onLearnMore={openDetail} />
        <Faq />
      </main>
      <Footer />

      <DetailOverlay open={overlay === 'detail'} onClose={closeOverlay} onApply={openForm} />
      <ApplicationForm open={overlay === 'form'} onClose={closeOverlay} onSuccess={handleSuccess} />
      <SuccessOverlay open={overlay === 'success'} onClose={closeOverlay} />
    </div>
  );
}
