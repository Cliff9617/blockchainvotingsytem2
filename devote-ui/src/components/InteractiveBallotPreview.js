import React, { useState } from 'react';
import { CheckCircleIcon, LockIcon, BallotBoxIcon } from './common/Icons';

/**
 * Interactive Kenyan Sample Ballot with Live Vote & Blockchain Hash Preview
 * Used on HowItWorksPage to visually demonstrate how casting a ballot connects
 * to immutable on-chain tallying.
 */
const INITIAL_CANDIDATES = [
  { id: 1, name: 'Amina Wanjiku', party: 'Kenya Unity Alliance', code: 'KUA', votes: 14820 },
  { id: 2, name: 'David Ochieng', party: 'Progressive Reform Party', code: 'PRP', votes: 13945 },
  { id: 3, name: 'Hassan Kiprop', party: 'Coastal & Rift Coalition', code: 'CRC', votes: 11210 },
];

const InteractiveBallotPreview = () => {
  const [candidates, setCandidates] = useState(INITIAL_CANDIDATES);
  const [selectedId, setSelectedId] = useState(1);
  const [castId, setCastId] = useState(null);

  const totalVotes = candidates.reduce((sum, c) => sum + c.votes, 0);

  const handleCastSampleVote = () => {
    if (castId !== null) {
      // Reset demo ballot
      setCandidates(INITIAL_CANDIDATES);
      setCastId(null);
      return;
    }
    setCandidates((prev) =>
      prev.map((c) => (c.id === selectedId ? { ...c, votes: c.votes + 1 } : c))
    );
    setCastId(selectedId);
  };

  return (
    <div className="bg-white rounded-3xl border border-dark-green-200 shadow-xl overflow-hidden mb-14">
      {/* Top Bar */}
      <div className="bg-gradient-to-r from-dark-green-800 via-dark-green-700 to-dark-green-900 px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
            <BallotBoxIcon className="w-5 h-5 text-green-300" />
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-green-300 font-semibold">
              Interactive Ballot Preview · Presidential Sample
            </p>
            <h3 className="font-display text-base font-bold">
              See How Your Vote Connects to the Blockchain Tally
            </h3>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-mono text-green-200">
          <LockIcon className="w-3.5 h-3.5" />
          <span>{castId ? 'Block #5849201 Confirmed' : 'Ready to Sign'}</span>
        </span>
      </div>

      {/* Split Ballot + Live Tally */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-dark-green-100">
        {/* Left: Digital Ballot Paper */}
        <div className="lg:col-span-7 p-6 md:p-8 bg-[#F6FAF7]">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-dark-green-700">
              Official Digital Ballot Paper
            </span>
            <span className="text-xs font-mono text-gray-500">Serial: KE-BALLOT-01</span>
          </div>

          <div className="space-y-3">
            {candidates.map((c) => {
              const isSelected = selectedId === c.id;
              const isCast = castId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={castId !== null}
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition-all duration-300 flex items-center justify-between gap-4 ${
                    isCast
                      ? 'bg-dark-green-700 border-dark-green-700 text-white shadow-lg scale-[1.01]'
                      : isSelected
                      ? 'bg-white border-dark-green-500 shadow-md'
                      : 'bg-white border-dark-green-100 hover:border-dark-green-300'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center font-display font-bold text-sm ${
                        isCast
                          ? 'bg-white/20 text-white'
                          : 'bg-dark-green-50 text-dark-green-800 border border-dark-green-100'
                      }`}
                    >
                      {c.code}
                    </div>
                    <div>
                      <p className={`font-display font-bold text-base ${isCast ? 'text-white' : 'text-dark-green-900'}`}>
                        {c.name}
                      </p>
                      <p className={`text-xs ${isCast ? 'text-green-200' : 'text-gray-500'}`}>
                        {c.party}
                      </p>
                    </div>
                  </div>

                  {/* Ballot Mark Box */}
                  <div
                    className={`w-9 h-9 rounded-lg border-2 flex items-center justify-center transition-all ${
                      isCast
                        ? 'bg-green-400 border-green-300 text-dark-green-900'
                        : isSelected
                        ? 'bg-dark-green-600 border-dark-green-600 text-white'
                        : 'border-gray-300 bg-gray-50'
                    }`}
                  >
                    {(isSelected || isCast) && <CheckCircleIcon className="w-5 h-5" />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-gray-600">
              {castId
                ? '✓ Sample vote sealed & recorded! Click Reset to try another candidate.'
                : 'Select a candidate above and click Cast Sample Vote.'}
            </p>
            <button
              type="button"
              onClick={handleCastSampleVote}
              className="btn-editorial px-6 py-2.5 rounded-xl bg-dark-green-700 hover:bg-dark-green-800 text-white text-sm font-semibold shadow-md"
            >
              {castId ? 'Reset Sample Ballot' : 'Cast Sample Vote →'}
            </button>
          </div>
        </div>

        {/* Right: Connected Live Tally & Receipt */}
        <div className="lg:col-span-5 p-6 md:p-8 bg-white flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-dark-green-700">
                Live Blockchain Tally
              </span>
              <span className="font-mono text-xs font-semibold text-dark-green-700 bg-dark-green-50 px-2.5 py-1 rounded-full">
                {totalVotes.toLocaleString()} votes
              </span>
            </div>

            <div className="space-y-4">
              {candidates.map((c) => {
                const pct = ((c.votes / totalVotes) * 100).toFixed(1);
                const isCast = castId === c.id;
                return (
                  <div key={c.id}>
                    <div className="flex items-center justify-between text-sm mb-1.5">
                      <span className="font-semibold text-dark-green-900 flex items-center gap-1.5">
                        {c.name}
                        {isCast && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-green-100 text-green-800 font-bold">
                            +1 YOUR VOTE
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-xs text-gray-600">
                        {c.votes.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 bg-dark-green-50 rounded-full overflow-hidden border border-dark-green-100">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isCast ? 'bg-green-500' : 'bg-dark-green-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 p-4 rounded-2xl bg-dark-green-50/80 border border-dark-green-100">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-dark-green-700 mb-1">
              Anonymous Vote Token (Keccak256)
            </p>
            <p className="font-mono text-xs text-dark-green-900 break-all">
              {castId
                ? `0x7f4c9a2e8b1d...${castId}e94a (Verified · Choice Hidden)`
                : '0x000000000000... (Cast sample vote to generate)'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default InteractiveBallotPreview;
