import React from 'react';
import Reveal from './common/Reveal';

const CallToAction = ({ onConnectWallet, onNavigate, onViewResults }) => {
  const handleViewResults = () => {
    if (onViewResults) {
      onViewResults();
    } else if (onNavigate) {
      onNavigate('results');
    } else {
      window.location.hash = 'results';
    }
  };

  return (
    <section className="py-24 bg-gradient-to-br from-dark-green-800 via-dark-green-800 to-dark-green-900 text-white relative overflow-hidden">
      {/* Subtle architectural grid */}
      <div
        className="absolute inset-0 opacity-[0.06] pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
        <Reveal>
          <p className="text-[11px] uppercase tracking-[0.22em] font-semibold text-emerald-300 mb-4">
            Participate Today
          </p>
          <h2 className="font-display text-3xl md:text-4xl lg:text-5xl font-bold mb-6 tracking-tight">
            Ready to Exercise Your Democratic Right?
          </h2>
          <p className="text-lg md:text-xl text-dark-green-100 mb-10 max-w-2xl mx-auto leading-relaxed">
            Verify your Kenyan National ID in under two minutes and cast an auditable ballot from anywhere in the country.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={() => {
                if (onNavigate) {
                  onNavigate('registration');
                } else {
                  window.location.hash = 'registration';
                }
              }}
              className="btn-editorial w-full sm:w-auto px-8 py-4 bg-white text-dark-green-800 font-semibold rounded-full shadow-xl hover:bg-emerald-50 hover:-translate-y-0.5"
            >
              Register Now →
            </button>
            <button
              onClick={handleViewResults}
              className="btn-editorial w-full sm:w-auto px-8 py-4 bg-transparent border border-white/30 text-white font-semibold rounded-full hover:bg-white/10 hover:border-white/50"
            >
              View Live Results
            </button>
          </div>
        </Reveal>
      </div>
    </section>
  );
};

export default CallToAction;
