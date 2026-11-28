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

  return (
    <section
      id="home"
      className="relative bg-gradient-to-br from-dark-green-800 via-dark-green-700 to-dark-green-900 text-white overflow-hidden"
    >
      {/* Background Artwork & Dotted Pattern */}
      <div
        className="absolute inset-0 bg-cover bg-center opacity-80 pointer-events-none"
        style={{ backgroundImage: "url('/images/hero-kenya-ballot.svg')" }}
      />
      <div className="absolute inset-0 opacity-10 pointer-events-none">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: 'radial-gradient(circle, #ffffff 1px, transparent 1px)',
            backgroundSize: '30px 30px',
          }}
        ></div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 md:py-28 relative z-10">
        <div className="text-center">
          {/* Badge */}
          <Reveal delay={0}>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 backdrop-blur-sm border border-white/15 mb-6">
              <ShieldCheckIcon className="w-4 h-4 text-green-300" />
              <span className="text-xs font-semibold tracking-wide uppercase text-dark-green-100">
                Official Blockchain Election Platform
              </span>
            </div>
          </Reveal>

          {/* Slogan */}
          <Reveal delay={70}>
            <p className="text-dark-green-200 text-sm md:text-base font-medium mb-4 tracking-wide">
              Kura Yako, Sauti Yako
            </p>
          </Reveal>

          {/* Main Heading */}
          <Reveal delay={130}>
            <h1 className="font-display text-4xl md:text-5xl lg:text-6xl font-bold mb-6 leading-tight">
              Your Vote. <span className="text-green-300">Your Future.</span>
            </h1>
          </Reveal>

          {/* Description */}
          <Reveal delay={190}>
            <p className="text-lg md:text-xl text-dark-green-100 max-w-3xl mx-auto mb-10 leading-relaxed">
              Kenya&apos;s blockchain-powered electoral system. Secure, transparent, and tamper-proof elections for all 47 counties.
            </p>
          </Reveal>

          {/* Buttons */}
          <Reveal delay={250}>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-14">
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
                onClick={() => {
                  if (onNavigate) {
                    onNavigate('registration');
                  } else {
                    window.location.hash = 'registration';
                  }
                }}
                className="btn-editorial px-8 py-4 bg-dark-green-600/80 border border-green-300/40 text-white font-semibold rounded-xl shadow-lg hover:bg-dark-green-600 hover:-translate-y-1"
              >
                Register as Voter
              </button>
              <button
                onClick={handleHowItWorksClick}
                className="btn-editorial px-8 py-4 bg-transparent border-2 border-white/30 text-white font-semibold rounded-xl hover:bg-white/10 hover:border-white/50"
              >
                How It Works
              </button>
            </div>
          </Reveal>

          {/* Visual Verification Highlights Strip */}
          <Reveal delay={300}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-3xl mx-auto mb-12 text-left">
              {[
                { label: 'National Reach', value: '47 Counties' },
                { label: 'ID Verification', value: '2nd Gen & Maisha' },
                { label: 'Biometric Check', value: 'Active Liveness AI' },
                { label: 'Audit Trail', value: 'Sepolia Blockchain' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="px-4 py-3 rounded-xl bg-white/10 backdrop-blur-sm border border-white/15"
                >
                  <p className="text-[10px] uppercase tracking-wider text-green-200 font-semibold">
                    {item.label}
                  </p>
                  <p className="text-sm font-semibold text-white mt-0.5">{item.value}</p>
                </div>
              ))}
            </div>
          </Reveal>

          {/* Election Timer */}
          <Reveal delay={350}>
            <div className="max-w-2xl mx-auto">
              <ElectionTimer
                electionStarted={electionStarted}
                electionEnded={electionEnded}
              />
            </div>
          </Reveal>
        </div>
      </div>

      {/* Bottom Wave */}
      <div className="absolute bottom-0 left-0 right-0 pointer-events-none">
        <svg viewBox="0 0 1440 120" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M0 120L60 105C120 90 240 60 360 45C480 30 600 30 720 37.5C840 45 960 60 1080 67.5C1200 75 1320 75 1380 75L1440 75V120H1380C1320 120 1200 120 1080 120C960 120 840 120 720 120C600 120 480 120 360 120C240 120 120 120 60 120H0Z"
            fill="white"
          />
        </svg>
      </div>
    </section>
  );
};

export default HeroSection;
