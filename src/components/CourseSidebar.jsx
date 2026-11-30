import React from 'react';
import { CheckCircle2, Lock, HelpCircle } from 'lucide-react';

export default function CourseSidebar({
  courseSteps,
  completedSteps,
  activeStepIndex,
  progressPercentage,
  isSidebarOpen,
  isMobileMenuOpen,
  setIsMobileMenuOpen,
  showResetModal,
  setShowResetModal,
  onSelectModule,
  onToggleComplete,
  onConfirmReset,
  onNavigateHelp,
}) {
  return (
    <>
      <aside
        id="main-sidebar"
        className={`
          ${isMobileMenuOpen ? 'flex' : 'hidden'}
          md:flex flex-col flex-shrink-0 bg-panel border-border-main z-40
          transition-all duration-300 ease-in-out overflow-y-auto custom-scrollbar
          fixed md:relative top-16 md:top-0 left-0 bottom-0 md:bottom-auto
          ${isSidebarOpen ? 'w-full md:w-80 border-r' : 'w-0 overflow-hidden border-r-0'}
          h-full
        `}
      >
        <div className="w-full md:w-80 flex-shrink-0 flex flex-col h-full justify-between">
          <div className="p-4 flex-1">
            <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-4 px-2">Course Modules</h2>
            <nav className="space-y-2" aria-label="Course modules">
              {courseSteps.map((step, index) => {
                const isCompleted = completedSteps.includes(index);
                const isActive = index === activeStepIndex;
                const isLocked = index > 0 && !completedSteps.includes(index - 1);

                return (
                  <div
                    key={`${step.id || ''}-${index}`}
                    className={`w-full text-left px-4 py-3 rounded-lg text-sm font-medium transition-all duration-200 flex justify-between items-center group relative ${
                      isActive
                        ? 'bg-muted text-accent-text border border-border-main shadow-accent'
                        : isLocked
                          ? 'text-gray-600 opacity-50'
                          : 'text-gray-400 hover:bg-muted/50 hover:text-main'
                    }`}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <button
                      disabled={isLocked}
                      onClick={() => {
                        onSelectModule(step.id);
                        setIsMobileMenuOpen(false);
                      }}
                      className="absolute inset-0 w-full h-full z-0 rounded-lg text-transparent select-none"
                      aria-current={isActive ? 'step' : undefined}
                      aria-label={`Go to module: ${step.title}`}
                    >
                      {step.title}
                    </button>
                    <div className="flex items-center gap-3 min-w-0 relative z-10 pointer-events-none">
                      <button
                        onClick={(e) => onToggleComplete(index, e)}
                        data-testid={`toggle-complete-${index}`}
                        className="flex-shrink-0 pointer-events-auto"
                        aria-label={isLocked ? 'Module locked' : isCompleted ? 'Mark module as incomplete' : 'Mark module as complete'}
                      >
                        {isLocked ? (
                          <Lock size={14} className="text-gray-600" aria-hidden="true" />
                        ) : isCompleted ? (
                          <CheckCircle2 size={14} className="text-accent-text" data-testid={`check-icon-${index}`} aria-hidden="true" />
                        ) : (
                          <div className={`w-3.5 h-3.5 rounded-full border ${isActive ? 'border-accent animate-pulse' : 'border-gray-500'}`} aria-hidden="true"></div>
                        )}
                      </button>
                      <span className="truncate">{step.title}</span>
                    </div>
                    <span className="text-[10px] opacity-40 whitespace-nowrap font-mono relative z-10 pointer-events-none">{step.duration}</span>

                    {isActive && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-accent rounded-r-full shadow-accent z-20"></div>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          {/* Global Progress */}
          <div className="p-6 border-t border-border-main bg-base">
            <div className="flex justify-between text-xs text-text-muted mb-2">
              <span>Progress</span>
              <span>{Math.round(progressPercentage)}%</span>
            </div>
            <div className="h-2 w-full bg-muted rounded-full overflow-hidden mb-4">
              <div
                className="h-full bg-accent progress-bar-fill transition-all duration-500 ease-out shadow-accent"
                style={{ width: `${progressPercentage}%` }}
              ></div>
            </div>
            <button
              onClick={() => setShowResetModal(true)}
              className="w-full py-2 text-[10px] font-mono text-gray-500 hover:text-red-400 border border-border-main hover:border-red-900/30 rounded transition-all uppercase tracking-tighter"
              aria-label="Reset all progress for this course"
            >
              Reset Progress
            </button>
            <button
              onClick={onNavigateHelp}
              className="w-full mt-2 py-2 text-[10px] font-mono text-gray-500 hover:text-accent-text border border-border-main hover:border-accent-border rounded transition-all uppercase tracking-tighter flex items-center justify-center gap-1.5"
              aria-label="Help and Troubleshooting"
            >
              <HelpCircle size={10} aria-hidden="true" />
              Help & Troubleshooting
            </button>
          </div>
        </div>
      </aside>

      {/* Reset Confirmation Modal */}
      {showResetModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-panel border border-border-main rounded-xl p-8 max-w-sm w-full shadow-[0_0_50px_rgba(0,0,0,0.5)]">
            <h3 className="text-xl font-bold text-main mb-4">Reset Progress?</h3>
            <p className="text-text-muted text-sm mb-8 leading-relaxed">
              Are you sure you want to reset your progress for this course? This cannot be undone.
            </p>
            <div className="flex flex-col gap-3">
              <button
                onClick={onConfirmReset}
                className="w-full py-3 bg-red-900/20 hover:bg-red-900/40 text-red-400 border border-red-900/50 rounded-lg font-bold transition-all"
              >
                Confirm Reset
              </button>
              <button
                onClick={() => setShowResetModal(false)}
                className="w-full py-3 bg-muted hover:bg-elevated text-gray-400 rounded-lg font-medium transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
