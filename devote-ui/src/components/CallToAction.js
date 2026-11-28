import React from 'react';
import Reveal from './common/Reveal';

const CallToAction = ({ onConnectWallet, onNavigate, onViewResults }) => {
  const handleViewResults = () => {
    const element = document.getElementById('results');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
    if (onViewResults) {
      onViewResults();
    } else if (onNavigate) {
      onNavigate('results');
    }
  };

  return (
    <section className="py-20 bg-gradient-to-br from-dark-green-700 via-dark-green-800 to-dark-green-900 text-white relative overflow-hidden">
      {/* Background Artwork & Pattern */}
      <div
        className="absolute inset-0 bg-cover bg-center opacity-75 pointer-events-none"
        style={{ backgroundImage: "url('/images/cta-democracy-bg.svg')" }}
      />
      <div className="absolute inset-0 opacity-5 pointer-events-none">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: 'radial-gradient(circle, #ffffff 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        ></div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
        <Reveal>
          <h2 className="font-display text-3xl md:text-4xl lg:text-5xl font-bold mb-6">
            Ready to Exercise Your Democratic Right?
          </h2>
          <p className="text-xl text-dark-green-100 mb-10 max-w-2xl mx-auto leading-relaxed">
            Join millions of Kenyans in shaping the future of our nation. Your vote matters — cast it with confidence.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={() => {
                if (onNavigate) {
                  onNavigate('vote');
                } else {
                  window.location.hash = 'vote';
                }
              }}
              className="btn-editorial px-8 py-4 bg-white text-dark-green-700 font-semibold rounded-xl shadow-xl hover:shadow-2xl hover:bg-gray-50 hover:-translate-y-1"
            >
              Sign In to Vote
            </button>
            <button
              onClick={handleViewResults}
              className="btn-editorial px-8 py-4 bg-transparent border-2 border-white/30 text-white font-semibold rounded-xl hover:bg-white/10 hover:border-white/50"
            >
              View Results
            </button>
          </div>
        </Reveal>
      </div>
    </section>
  );
};

export default CallToAction;
