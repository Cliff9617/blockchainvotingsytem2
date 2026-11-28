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
    <div className="h-full bg-white rounded-2xl shadow-lg p-6 hover:shadow-xl transition-all duration-500 ease-editorial transform hover:-translate-y-2 border border-dark-green-100/80 hover:border-dark-green-300 group">
      <div className="flex items-center justify-between mb-5">
        <div className="w-12 h-12 rounded-xl bg-dark-green-50 flex items-center justify-center group-hover:bg-dark-green-700 transition-colors duration-300">
          <Icon className="w-6 h-6 text-dark-green-600 group-hover:text-white transition-colors duration-300" />
        </div>
        <span className="font-mono text-xs font-semibold text-dark-green-400">
          0{index + 1}
        </span>
      </div>
      <h3 className="font-display text-xl font-bold text-dark-green-800 mb-3">{title}</h3>
      <p className="text-gray-600 leading-relaxed">{description}</p>
    </div>
  </Reveal>
);

const FeaturesSection = () => {
  const features = [
    {
      Icon: LockIcon,
      title: 'Blockchain Security',
      description: 'Every vote is cryptographically secured on the blockchain, making it immutable and tamper-proof.',
    },
    {
      Icon: CheckCircleIcon,
      title: 'Zero Double Voting',
      description: 'Smart contracts ensure each registered voter can cast exactly one vote, eliminating fraud.',
    },
    {
      Icon: MapPinIcon,
      title: 'Region-Locked Ballots',
      description: 'Voters only see candidates relevant to their county, constituency, and ward.',
    },
    {
      Icon: EyeIcon,
      title: 'Full Transparency',
      description: 'All votes are publicly verifiable on the blockchain while maintaining voter privacy.',
    },
    {
      Icon: IdCardIcon,
      title: 'Identity Verification',
      description: 'Integration with national ID systems ensures only eligible Kenyans can vote.',
    },
    {
      Icon: BoltIcon,
      title: 'Instant Results',
      description: 'Real-time vote counting and result publication as soon as voting ends.',
    },
  ];

  const workflowSteps = [
    {
      step: '01',
      title: 'Upload Kenyan ID (Front & Back)',
      detail: 'AI + OCR extracts your ID number, full names, and home district automatically.',
    },
    {
      step: '02',
      title: 'Biometric Liveness & Location Check',
      detail: 'Turn right, turn left, and confirm your current county via IP/GPS.',
    },
    {
      step: '03',
      title: 'Cast Verifiable Blockchain Ballot',
      detail: 'Vote across all 6 Kenyan elective positions with an immutable receipt.',
    },
  ];

  return (
    <section id="how-it-works" className="py-20 bg-[#F6FAF7] relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <Reveal>
          <div className="text-center mb-12">
            <h2 className="font-display text-3xl md:text-4xl font-bold text-dark-green-800 mb-4">
              Built for Kenya&apos;s Democracy
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              DeVote combines cutting-edge blockchain technology with electoral best practices to deliver a voting system Kenyans can trust.
            </p>
          </div>
        </Reveal>

        {/* Visual 3-Step Workflow Banner */}
        <Reveal delay={60}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-12 bg-gradient-to-r from-dark-green-800 via-dark-green-700 to-dark-green-800 rounded-2xl p-6 text-white shadow-xl">
            {workflowSteps.map((item) => (
              <div key={item.step} className="bg-white/10 backdrop-blur-sm rounded-xl p-4 border border-white/15">
                <span className="font-mono text-xs font-bold text-green-300">STEP {item.step}</span>
                <h3 className="font-display text-base font-bold mt-1 mb-1">{item.title}</h3>
                <p className="text-xs text-dark-green-100 leading-relaxed">{item.detail}</p>
              </div>
            ))}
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
              delay={index * 80}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default FeaturesSection;
