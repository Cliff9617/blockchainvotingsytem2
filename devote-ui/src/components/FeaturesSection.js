import React from 'react';
import Reveal from './common/Reveal';
import {
  LockIcon,
  CheckCircleIcon,
  MapPinIcon,
  EyeIcon,
  IdCardIcon,
  BoltIcon,
} from './common/Icons';

const FeatureCard = ({ index, Icon, title, description, delay }) => (
  <Reveal delay={delay}>
    <div className="h-full bg-white rounded-2xl p-7 border border-dark-green-100 hover:border-dark-green-400 shadow-sm hover:shadow-xl transition-all duration-500 ease-editorial hover:-translate-y-1.5 group">
      <div className="flex items-center justify-between mb-6">
        <div className="w-12 h-12 rounded-xl bg-dark-green-50 border border-dark-green-100 flex items-center justify-center group-hover:bg-dark-green-700 group-hover:border-dark-green-700 transition-colors duration-300">
          <Icon className="w-6 h-6 text-dark-green-700 group-hover:text-white transition-colors duration-300" />
        </div>
        <span className="font-mono text-xs font-semibold text-dark-green-400 group-hover:text-dark-green-600 transition-colors">
          0{index + 1}
        </span>
      </div>
      <h3 className="font-display text-xl font-bold text-dark-green-900 mb-2.5">{title}</h3>
      <p className="text-gray-600 text-sm leading-relaxed">{description}</p>
    </div>
  </Reveal>
);

const FeaturesSection = () => {
  const features = [
    {
      Icon: LockIcon,
      title: 'Blockchain Security',
      description:
        'Every vote is cryptographically secured on the blockchain, making ballots immutable and tamper-evident.',
    },
    {
      Icon: CheckCircleIcon,
      title: 'Zero Double Voting',
      description:
        'Smart contracts and unique vote tokens ensure each verified voter can cast exactly one ballot per position.',
    },
    {
      Icon: MapPinIcon,
      title: 'Out-of-County & Geo-Locked',
      description:
        'Vote accurately for your current county, constituency, and ward with IP/GPS verification even away from home.',
    },
    {
      Icon: EyeIcon,
      title: 'End-to-End Receipts',
      description:
        'Receive a cryptographic verification ID to confirm your ballot was recorded without revealing your candidate choice.',
    },
    {
      Icon: IdCardIcon,
      title: 'Biometric & ID Verification',
      description:
        'Multi-layer OCR (2nd Gen & Maisha Card), LinkedIn-style active liveness, and 68-landmark facial matching.',
    },
    {
      Icon: BoltIcon,
      title: 'Transparent Tallying',
      description:
        'Real-time auditable vote counting with multi-signature election governance and instant result publication.',
    },
  ];

  return (
    <section id="how-it-works" className="py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl mb-14">
            <p className="text-[11px] uppercase tracking-[0.2em] font-semibold text-dark-green-600 mb-3">
              Architecture of Trust
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-bold text-dark-green-900 mb-4">
              Built for Kenya&apos;s Democracy
            </h2>
            <p className="text-base md:text-lg text-gray-600 leading-relaxed">
              DeVote unites biometric identity assurance with transparent blockchain settlement to deliver an election platform Kenyans can verify and trust.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map((feature, index) => (
            <FeatureCard
              key={index}
              index={index}
              Icon={feature.Icon}
              title={feature.title}
              description={feature.description}
              delay={index * 70}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default FeaturesSection;
