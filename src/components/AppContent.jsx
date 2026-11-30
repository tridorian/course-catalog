import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  ChevronLeft,
  Menu,
  X,
  Lock,
  AlertTriangle,
  Trophy,
  History,
  ArrowDown,
  LogIn,
  LogOut,
  User,
} from 'lucide-react';

import ModuleRenderer from './ModuleRenderer';
import SyncStatus from './SyncStatus';
import GlobalControls from './GlobalControls';
import BadgeCelebration from './BadgeCelebration';
import CourseSidebar from './CourseSidebar';
import CourseMap from './CourseMap';
import { useCourseProgress } from '../hooks/useCourseProgress';
import { fetchCourseManifest, fetchCourseMetadata, fetchModuleContent } from '../services/contentLoader';
import * as contentLoaderService from '../services/contentLoader';
import { checkUserRole } from '../services/roleManager';
import { extractQuizQuestions } from '../services/quizParser';
import { useAuth } from '../context/AuthContext';
import { APP_CONFIG } from '../config';

export default function AppContent({ theme, setTheme }) {
  const { user, role: authRole, isAuthenticated, signIn, signOut } = useAuth();
  const [courseMetadata, setCourseMetadata] = useState(null);
  const [courseSteps, setCourseSteps] = useState([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isBannerDismissed, setIsBannerDismissed] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showScrollIndicator, setShowScrollIndicator] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [activeStepQuizPassed, setActiveStepQuizPassed] = useState(true);
  const [trackManifest, setTrackManifest] = useState(null);
  const [userRole, setUserRole] = useState('student');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const { trackId, courseId, moduleId } = useParams();
  const navigate = useNavigate();

  const currentTrackId = trackId;
  const currentCourseId = courseId;

  let activeStepIndex = 0;
  if (moduleId) {
    const index = courseSteps.findIndex(s => String(s.id) === String(moduleId));
    if (index !== -1) {
      activeStepIndex = index;
    }
  }

  const {
    completedSteps,
    setCompletedSteps,
    syncStatus,
    resumeSession,
    isResumeBannerVisible,
    setIsResumeBannerVisible,
    setIsProgressLoaded,
    hydrateProgress,
    handleRetrySync,
    handleResetProgress: resetStoredProgress,
    handleToggleComplete,
    markAllCompleted,
  } = useCourseProgress({
    trackId: currentTrackId,
    courseId: currentCourseId,
    moduleId,
    courseSteps,
    activeStepIndex,
    activeStepQuizPassed,
    isBannerDismissed,
  });

  // Load course manifest, metadata, and progress
  useEffect(() => {
    async function loadCourse() {
      setIsLoading(true);
      setIsProgressLoaded(false);
      setError(null);
      try {
        const manifest = await fetchCourseManifest(currentTrackId, currentCourseId);
        const metadata = await fetchCourseMetadata(currentTrackId, currentCourseId, manifest.metadata);
        setCourseMetadata(metadata);

        let trackData = null;
        if (typeof contentLoaderService.fetchTrackManifest === 'function') {
          try {
            trackData = await contentLoaderService.fetchTrackManifest(currentTrackId);
          } catch (e) {
            console.error('Failed to load track manifest:', e);
          }
        }
        setTrackManifest(trackData);

        let role = 'student';
        if (typeof checkUserRole === 'function') {
          try {
            role = await checkUserRole();
          } catch (e) {
            console.error('Failed to check user role:', e);
          }
        }
        setUserRole(role || 'student');

        const stepPromises = manifest.modules.map(async (mod) => {
          const moduleData = await fetchModuleContent(currentTrackId, currentCourseId, mod.file);
          moduleData._sourceFile = `public/content/tracks/${currentTrackId}/${currentCourseId}/${mod.file}`;
          return moduleData;
        });

        const steps = await Promise.all(stepPromises);
        setCourseSteps(steps);

        await hydrateProgress();

        setIsLoading(false);
        setIsProgressLoaded(true);
      } catch (err) {
        console.error('Failed to load course content:', err);
        setError(err.message);
        setIsLoading(false);
        setIsProgressLoaded(true);
      }
    }

    loadCourse();
  }, [currentTrackId, currentCourseId, isBannerDismissed, hydrateProgress, setIsProgressLoaded]);

  const effectiveUserRole = authRole || userRole || 'student';
  const previewModuleLimit = Math.max(1, Math.ceil(courseSteps.length * (APP_CONFIG.previewModuleLimitPercent || 0.2)));
  const isPreviewGated = !isAuthenticated && activeStepIndex >= previewModuleLimit;

  // Scroll indicator hook
  useEffect(() => {
    const handleScroll = () => {
      const doc = document.documentElement;
      const totalHeight = doc.scrollHeight;
      const scrolled = window.innerHeight + window.scrollY;
      setShowScrollIndicator(totalHeight - scrolled > 120 && doc.scrollHeight > window.innerHeight + 100);
    };

    window.addEventListener('scroll', handleScroll);
    window.addEventListener('resize', handleScroll);
    const timer = setTimeout(handleScroll, 600);

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      clearTimeout(timer);
    };
  }, [moduleId, activeStepIndex, courseSteps]);

  const activeStep = courseSteps[activeStepIndex];
  const totalSteps = courseSteps.length;
  const progressPercentage = totalSteps > 0 ? (completedSteps.length / totalSteps) * 100 : 0;

  // Re-evaluate quiz unlocking whenever module, step index, activeStep or completedSteps changes
  useEffect(() => {
    if (!activeStep) return;
    const questions = extractQuizQuestions(activeStep.blocks);
    const hasQuiz = questions && questions.length > 0;
    setActiveStepQuizPassed(!hasQuiz || completedSteps.includes(activeStepIndex));
  }, [moduleId, activeStepIndex, activeStep, completedSteps]);

  // Scroll to top when step changes
  useEffect(() => {
    if (activeStepIndex !== 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeStepIndex]);

  const goToNext = () => {
    if (activeStepIndex < totalSteps - 1) {
      const nextIndex = activeStepIndex + 1;
      navigate(`/${currentTrackId}/${currentCourseId}/${courseSteps[nextIndex].id}`);
      if (!completedSteps.includes(activeStepIndex)) {
        setCompletedSteps(prev => [...prev, activeStepIndex]);
      }
    }
  };

  const goToPrev = () => {
    if (activeStepIndex > 0) {
      navigate(`/${currentTrackId}/${currentCourseId}/${courseSteps[activeStepIndex - 1].id}`);
    }
  };

  const completeCourse = () => {
    markAllCompleted();
    setShowCelebration(true);
  };

  const handleResetProgress = async () => {
    await resetStoredProgress();
    setShowResetModal(false);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center">
        <div className="text-accent-text font-mono animate-pulse text-xl tracking-widest">
          LOADING TRIDORIAN MISSION...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-panel border border-red-900/50 rounded-lg p-8 text-center shadow-[0_0_30px_rgba(220,38,38,0.1)]">
          <AlertTriangle size={48} className="text-red-500 mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-bold text-red-500 mb-2 uppercase tracking-tighter">Mission Interrupted</h2>
          <p className="text-gray-400 font-mono text-sm mb-6">{error}</p>
          <button
            onClick={() => navigate('/')}
            className="px-6 py-2 bg-red-900/20 hover:bg-red-900/40 text-red-400 border border-red-900/50 rounded font-mono text-xs transition-all"
          >
            RETURN TO DASHBOARD
          </button>
        </div>
      </div>
    );
  }

  if (!activeStep && moduleId) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center">
        <div className="text-red-500 font-mono text-xl tracking-widest">
          ERROR: MISSION CONTENT NOT FOUND.
        </div>
      </div>
    );
  }

  const activeCourses = trackManifest?.courses?.filter(
    course => userRole === 'admin' || course.status !== 'Draft'
  ) || [];
  const currentCourseIndex = activeCourses.findIndex(c => c.id === currentCourseId);
  const nextCourse = currentCourseIndex !== -1 && currentCourseIndex < activeCourses.length - 1
    ? activeCourses[currentCourseIndex + 1]
    : null;
  const trackCompleted = currentCourseIndex !== -1 && currentCourseIndex === activeCourses.length - 1;

  return (
    <div className="min-h-screen bg-base text-main font-sans flex flex-col selection:bg-accent selection:text-accent-fg relative overflow-hidden h-screen">
      <div className="theme-pattern-grid" />

      {/* Top Header Bar */}
      <header className="h-16 flex-shrink-0 bg-panel border-b border-border-main px-4 md:px-6 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-3 md:gap-4 min-w-0">
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="md:hidden p-1.5 rounded-lg text-text-muted hover:text-main hover:bg-muted transition-colors flex-shrink-0"
            title="Toggle Menu"
            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={isMobileMenuOpen}
            aria-controls="main-sidebar"
          >
            {isMobileMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>

          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="hidden md:block p-1.5 rounded-lg text-text-muted hover:text-main hover:bg-muted transition-colors flex-shrink-0"
            title="Toggle Sidebar"
            aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={isSidebarOpen}
            aria-controls="main-sidebar"
          >
            <Menu size={20} aria-hidden="true" />
          </button>

          <div className="flex items-center">
            <button
              onClick={() => navigate('/')}
              className="font-extrabold text-lg md:text-xl text-accent-text tracking-[0.2em] hover:opacity-85 transition-opacity whitespace-nowrap focus:outline-none"
              aria-label="Return to Home Dashboard"
            >
              TRIDORIAN
            </button>
          </div>

          <div className="hidden md:block w-px h-6 bg-border-main" />

          <div className="hidden md:block text-xs font-mono uppercase text-text-muted truncate max-w-[240px] lg:max-w-[400px]" title={courseMetadata?.title}>
            {courseMetadata?.title || 'LABS // UNKNOWN'}
          </div>
        </div>

        <div className="flex items-center gap-3 md:gap-4 flex-shrink-0">
          <div className="hidden sm:block">
            <SyncStatus status={syncStatus} onRetry={handleRetrySync} />
          </div>

          {!isAuthenticated ? (
            <button
              onClick={signIn}
              className="flex items-center gap-2 px-3 py-1.5 bg-accent text-accent-fg rounded-full text-[10px] font-mono font-bold hover:brightness-110 transition-all uppercase tracking-wider shadow-accent"
              aria-label="Sign In with Google"
            >
              <LogIn size={12} />
              <span className="hidden sm:inline">Sign In with Google</span>
              <span className="sm:hidden">Sign In</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 px-2.5 py-1 bg-panel border border-border-main rounded-full text-xs font-mono">
              {user?.picture ? (
                <img src={user.picture} alt="" className="w-4 h-4 rounded-full border border-border-main" />
              ) : (
                <User size={12} className="text-accent-text" />
              )}
              <span className="text-main font-medium hidden sm:inline truncate max-w-[120px]">{user?.email || 'User'}</span>
              {effectiveUserRole === 'admin' && (
                <span className="px-1.5 py-0.5 bg-accent/20 text-accent-text border border-accent-border text-[8px] font-bold rounded uppercase">
                  Admin
                </span>
              )}
              <button
                onClick={signOut}
                className="ml-1 text-text-muted hover:text-red-400 transition-colors p-0.5"
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut size={12} />
              </button>
            </div>
          )}

          <GlobalControls theme={theme} setTheme={setTheme} />
        </div>
      </header>

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-row relative overflow-hidden h-[calc(100vh-64px)]">
        <CourseSidebar
          courseSteps={courseSteps}
          completedSteps={completedSteps}
          activeStepIndex={activeStepIndex}
          progressPercentage={progressPercentage}
          isSidebarOpen={isSidebarOpen}
          isMobileMenuOpen={isMobileMenuOpen}
          setIsMobileMenuOpen={setIsMobileMenuOpen}
          showResetModal={showResetModal}
          setShowResetModal={setShowResetModal}
          onSelectModule={(stepId) => navigate(`/${currentTrackId}/${currentCourseId}/${stepId}`)}
          onToggleComplete={handleToggleComplete}
          onConfirmReset={handleResetProgress}
          onNavigateHelp={() => navigate('/help')}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col h-full relative overflow-y-auto overflow-x-hidden custom-scrollbar pb-24 md:pb-12">
          {isResumeBannerVisible && resumeSession && !isBannerDismissed && (
            <div className="bg-muted border-b border-accent-border p-4 animate-in slide-in-from-top duration-500 z-50 flex-shrink-0">
              <div className="max-w-4xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center border border-accent-border">
                    <History size={20} className="text-accent-text" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-main">Resume Session?</div>
                    <div className="text-xs text-text-muted font-mono">
                      You were last working on <span className="text-accent-text">{resumeSession.courseId} / {resumeSession.moduleId}</span>
                    </div>
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setIsResumeBannerVisible(false);
                      setIsBannerDismissed(true);
                    }}
                    className="px-4 py-1.5 text-xs font-mono text-gray-400 hover:text-main transition-colors"
                  >
                    DISMISS
                  </button>
                  <button
                    onClick={() => {
                      navigate(`/${resumeSession.trackId}/${resumeSession.courseId}/${resumeSession.moduleId}`);
                      setIsResumeBannerVisible(false);
                    }}
                    className="px-4 py-1.5 bg-accent text-accent-fg text-xs font-bold rounded flex items-center gap-2 hover:brightness-110 transition-all"
                  >
                    RESUME MISSION
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-accent/5 rounded-full blur-[120px] pointer-events-none -z-10"></div>

          <main className="flex-grow p-6 md:p-12 lg:p-16 max-w-4xl mx-auto w-full z-10">
            {/* Breadcrumbs */}
            <div className="mb-4 text-xs font-mono text-gray-500 tracking-wider">
              <button onClick={() => navigate(`/${currentTrackId}`)} className="hover:text-accent-text transition-colors">
                {trackManifest?.title || currentTrackId}
              </button>
              <span className="opacity-50 mx-1">/</span>
              <button onClick={() => navigate(`/${currentTrackId}/${currentCourseId}`)} className="hover:text-accent-text transition-colors">
                {courseMetadata?.title || currentCourseId}
              </button>
              {moduleId ? <><span className="opacity-50 mx-1">/</span> <span className="text-text-muted">{activeStep?.title}</span></> : null}
            </div>

            {!moduleId ? (
              <CourseMap
                courseTitle={courseMetadata?.title}
                courseSteps={courseSteps}
                completedSteps={completedSteps}
                onSelectModule={(stepId) => navigate(`/${currentTrackId}/${currentCourseId}/${stepId}`)}
              />
            ) : (
              <>
                <div className="mb-8 flex items-center justify-between">
                  <div className="text-xs font-mono text-text-muted tracking-widest uppercase">
                    Module {activeStepIndex + 1} <span className="opacity-30 mx-2">//</span> {activeStep.title.replace(/^\d+\.\s*/, '')}
                  </div>
                  <div className="text-[10px] font-mono text-gray-500">
                    {activeStepIndex + 1} / {totalSteps}
                  </div>
                </div>

                <div className="h-1 w-full bg-muted rounded-full overflow-hidden mb-12">
                  <div
                    className="h-full bg-gradient-to-r from-border-main to-accent transition-all duration-700 ease-in-out"
                    style={{ width: `${((activeStepIndex + 1) / totalSteps) * 100}%` }}
                  ></div>
                </div>

                <h1 className="text-3xl font-extrabold text-main mb-8">{activeStep.title}</h1>

                {isPreviewGated ? (
                  <div className="my-8 p-8 md:p-12 bg-panel border border-border-main rounded-2xl text-center shadow-xl relative overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-500">
                    <div className="w-16 h-16 bg-accent/10 border border-accent-border rounded-full flex items-center justify-center mx-auto mb-6">
                      <Lock size={32} className="text-accent-text" />
                    </div>
                    <div className="font-mono text-xs tracking-widest text-accent-text uppercase mb-2">
                      Preview Limit Reached
                    </div>
                    <h2 className="text-2xl md:text-3xl font-bold text-main mb-4">
                      Unlock Full Course Access
                    </h2>
                    <p className="text-text-muted text-sm md:text-base max-w-xl mx-auto mb-8 leading-relaxed">
                      PREVIEW LIMIT REACHED: You are previewing the first 20% of this course. Sign in with your Google account to unlock all modules, complete labs, and sync your mission progress to Google Drive.
                    </p>
                    <button
                      onClick={signIn}
                      className="px-8 py-3 bg-accent text-accent-fg font-bold rounded-xl hover:brightness-110 shadow-accent transition-all text-sm uppercase tracking-wider inline-flex items-center gap-3"
                    >
                      <LogIn size={18} />
                      Sign In with Google
                    </button>
                  </div>
                ) : (
                  <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    <ModuleRenderer
                      module={activeStep}
                      sourceFile={activeStep?._sourceFile}
                      onQuizPassed={() => setActiveStepQuizPassed(true)}
                    />
                  </div>
                )}
              </>
            )}
          </main>

          {/* Bottom Navigation Bar */}
          {moduleId && (
            <footer className="sticky bottom-0 w-full bg-panel border-t border-border-main p-4 px-6 md:px-12 flex justify-between items-center z-30 flex-shrink-0">
              <button
                onClick={goToPrev}
                disabled={activeStepIndex === 0}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${
                  activeStepIndex === 0
                    ? 'text-gray-600 cursor-not-allowed'
                    : 'text-main hover:bg-muted'
                }`}
                aria-label="Previous module"
              >
                <ChevronLeft size={20} aria-hidden="true" />
                Back
              </button>

              {isPreviewGated ? (
                <button
                  onClick={signIn}
                  className="flex items-center gap-2 px-6 py-2 bg-accent text-accent-fg rounded-lg font-bold hover:brightness-110 shadow-accent transition-all text-sm"
                  aria-label="Sign In with Google to Unlock"
                >
                  <Lock size={16} />
                  Sign In with Google to Unlock
                </button>
              ) : activeStepIndex === totalSteps - 1 ? (
                completedSteps.includes(activeStepIndex) ? (
                  <div className="flex gap-3">
                    <button
                      onClick={completeCourse}
                      className="flex items-center gap-2 px-4 py-2 border border-border-main text-text-muted hover:text-main rounded-lg font-medium transition-colors"
                      aria-label="Review course badge"
                    >
                      <Trophy size={16} aria-hidden="true" />
                      Review Badge
                    </button>
                    {nextCourse ? (
                      <button
                        onClick={() => navigate(`/${currentTrackId}/${nextCourse.id}`)}
                        className="flex items-center gap-2 px-6 py-2 bg-accent text-accent-fg rounded-lg font-bold hover:brightness-110 shadow-accent transition-all"
                        aria-label={`Continue to next course: ${nextCourse.title}`}
                      >
                        Next Course
                        <ChevronRight size={20} aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        onClick={() => navigate('/')}
                        className="flex items-center gap-2 px-6 py-2 bg-accent text-accent-fg rounded-lg font-bold hover:brightness-110 shadow-accent transition-all"
                        aria-label="Complete track and return to catalog"
                      >
                        Complete Track
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    disabled={!activeStepQuizPassed}
                    onClick={completeCourse}
                    className={`flex items-center gap-2 px-6 py-2 rounded-lg font-bold transition-all ${
                      activeStepQuizPassed
                        ? 'bg-accent text-accent-fg hover:brightness-110 shadow-accent animate-pulse'
                        : 'bg-muted text-gray-500 border border-border-main cursor-not-allowed opacity-50'
                    }`}
                    aria-label="Complete this course"
                  >
                    {activeStepQuizPassed ? <Trophy size={20} aria-hidden="true" /> : <Lock size={20} aria-hidden="true" />}
                    Complete Course
                  </button>
                )
              ) : (
                <button
                  disabled={!activeStepQuizPassed}
                  onClick={goToNext}
                  className={`flex items-center gap-2 px-6 py-2 rounded-lg font-bold transition-all ${
                    activeStepQuizPassed
                      ? 'bg-accent text-accent-fg hover:brightness-110 shadow-accent'
                      : 'bg-muted text-gray-500 border border-border-main cursor-not-allowed opacity-50'
                  }`}
                  aria-label="Next module"
                >
                  {!activeStepQuizPassed && <Lock size={16} aria-hidden="true" />}
                  Next
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              )}
            </footer>
          )}
        </div>
      </div>

      {showScrollIndicator && (
        <div className="fixed bottom-24 md:bottom-8 right-6 bg-accent backdrop-blur text-accent-fg px-4 py-2 rounded-full flex items-center gap-2 text-xs font-bold shadow-accent animate-bounce z-40">
          <span>Scroll down to proceed</span>
          <ArrowDown size={14} aria-hidden="true" />
        </div>
      )}

      {showCelebration && (
        <BadgeCelebration
          badgeTitle={courseMetadata?.title || 'Course Completed'}
          trackName={trackManifest?.title || trackId}
          nextCourse={nextCourse}
          trackCompleted={trackCompleted}
          onNextCourse={() => {
            setShowCelebration(false);
            if (nextCourse) {
              navigate(`/${currentTrackId}/${nextCourse.id}`);
            }
          }}
          onReturnToDashboard={() => {
            setShowCelebration(false);
            navigate('/');
          }}
          onDismiss={() => {
            setShowCelebration(false);
            navigate(`/${currentTrackId}`);
          }}
        />
      )}
    </div>
  );
}
