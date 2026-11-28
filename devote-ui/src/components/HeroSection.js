import React from 'react';
import ElectionTimer from './ElectionTimer';
import { ShieldCheckIcon } from './common/Icons';
import Reveal from './common/Reveal';

const HeroSection = ({ onConnectWallet, onNavigate, electionStarted, electionEnded }) => {
  const handleHowItWorksClick = () => {
    const element = document.getElementById('how-it-works');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const goTo = (page) => {
    if (onNavigate) {
      onNavigate(page);
    } else {
      window.location.hash = page;
    }
  };

  return (
    <section
      id="home"
      className="relative bg-gradient-to-b from-dark-green-900 via-dark-green-800 to-dark-green-700 text-white overflow-hidden"
    >
      {/* Subtle architectural grid + ambient emerald glow */}
      <div
        className="absolute inset-0 opacity-[0.07] pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[780px] h-[360px] bg-emerald-400/15 blur-3xl rounded-full pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-20 pb-28 md:pt-28 md:pb-36 relative z-10">
        <div className="text-center max-w-4xl mx-auto">
          <Reveal delay={0}>
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/10 backdrop-blur-sm border border-white/15 mb-6">
              <ShieldCheckIcon className="w-4 h-4 text-emerald-300" />
              <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-emerald-100">
                Republic of Kenya · Verifiable Digital Ballot
              </span>
            </div>
          </Reveal>

          <Reveal delay={80}>
            <p className="text-emerald-200/90 text-xs md:text-sm font-semibold uppercase tracking-[0.22em] mb-4">
              Kura Yako, Sauti Yako
            </p>
          </Reveal>

          <Reveal delay={140}>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold mb-6 leading-[1.08] tracking-tight">
              Your Vote. <span className="text-emerald-300">Cryptographically</span> Secured.
            </h1>
          </Reveal>

          <Reveal delay={200}>
            <p className="text-base sm:text-lg md:text-xl text-dark-green-100/95 max-w-2xl mx-auto mb-10 leading-relaxed">
              Biometric Kenyan ID verification, active liveness protection, and immutable blockchain
              tallying across all 47 counties.
            </p>
          </Reveal>

          {/* Editorial CTA Cluster */}
          <Reveal delay={260}>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mb-12">
              <button
                onClick={() => goTo('registration')}
                className="btn-editorial w-full sm:w-auto px-8 py-4 bg-white text-dark-green-800 font-semibold rounded-full shadow-xl hover:bg-emerald-50 hover:-translate-y-0.5 inline-flex items-center justify-center gap-2 group"
              >
                <span>Register as Voter</span>
                <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
              </button>
              <button
                onClick={() => goTo('vote')}
                className="btn-editorial w-full sm:w-auto px-8 py-4 bg-emerald-500/20 border border-emerald-300/40 text-white font-semibold rounded-full hover:bg-emerald-500/30 hover:-translate-y-0.5"
              >
                Sign In to Vote
              </button>
              <button
                onClick={handleHowItWorksClick}
                className="btn-editorial w-full sm:w-auto px-6 py-4 bg-transparent text-emerald-100 font-medium rounded-full hover:bg-white/10"
              >
                How It Works
              </button>
            </div>
          </Reveal>

          {/* Trust Pillars Strip */}
          <Reveal delay={320}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-3xl mx-auto mb-12 text-left">
              {[
                { label: 'Coverage', value: '47 Counties' },
                { label: 'Identity', value: '2nd Gen & Maisha' },
                { label: 'Liveness', value: 'Active 3-Layer AI' },
                { label: 'Ledger', value: 'Immutable Audit' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="px-4 py-3 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15"
                >
                  <p className="text-[10px] uppercase tracking-[0.16em] text-emerald-200/80 font-semibold">
                    {item.label}
                  </p>
                  <p className="text-sm font-semibold text-white mt-0.5">{item.value}</p>
                </div>
              ))}
            </div>
          </Reveal>

          {/* Election Timer */}
          <Reveal delay={380}>
            <div className="max-w-2xl mx-auto">
              <ElectionTimer electionStarted={electionStarted} electionEnded={electionEnded} />
            </div>
          </Reveal>
        </div>
      </div>

      {/* Crisp Architectural Curve Transition into White */}
      <div className="absolute bottom-0 left-0 right-0 leading-none">
        <svg viewBox="0 0 1440 80" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-auto">
          <path d="M0 80H1440V20C1120 72 320 72 0 20V80Z" fill="#FFFFFF" />
        </svg>
      </div>
    </section>
  );
};

export default HeroSection;
