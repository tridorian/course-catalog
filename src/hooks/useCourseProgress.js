import { useState, useEffect, useCallback } from 'react';
import { loadProgress, saveCourseProgress, syncOfflineQueue } from '../services/googleDrive';
import { getAccessToken } from '../services/googleAuth';
import { extractQuizQuestions } from '../services/quizParser';
import { saveCustomTheme } from '../services/customTheme';

export function useCourseProgress({
  trackId,
  courseId,
  moduleId,
  courseSteps,
  activeStepIndex,
  activeStepQuizPassed,
  isBannerDismissed,
}) {
  const [completedSteps, setCompletedSteps] = useState([]);
  const [syncStatus, setSyncStatus] = useState('synced');
  const [driveFileId, setDriveFileId] = useState(null);
  const [resumeSession, setResumeSession] = useState(null);
  const [isResumeBannerVisible, setIsResumeBannerVisible] = useState(false);
  const [isProgressLoaded, setIsProgressLoaded] = useState(false);

  // Handle offline queue sync when connection is restored
  useEffect(() => {
    const handleOnline = () => {
      syncOfflineQueue();
    };
    window.addEventListener('online', handleOnline);
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      syncOfflineQueue();
    }
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const hydrateProgress = useCallback(async () => {
    const token = getAccessToken();
    let progress = null;
    if (token) {
      const res = await loadProgress();
      progress = res.progress;
      setDriveFileId(res.fileId);
      if (res.syncError) {
        setSyncStatus('error');
      } else if (res.fileId) {
        setSyncStatus('synced');
      }
    } else {
      try {
        progress = JSON.parse(localStorage.getItem('agy_local_progress') || '{}');
      } catch (e) {
        console.error('Failed to load local progress:', e);
      }
    }

    if (progress) {
      if (progress._custom_themes) {
        localStorage.setItem('tridorian_custom_themes_list', JSON.stringify(progress._custom_themes));
      }
      if (progress._custom_theme) {
        saveCustomTheme(progress._custom_theme);
      }

      const currentProgress = progress[`${trackId}_${courseId}`];
      if (currentProgress && currentProgress.completedIndices) {
        setCompletedSteps(currentProgress.completedIndices.map(Number));
      } else {
        setCompletedSteps([]);
      }

      // Resume session check
      let newest = null;
      for (const [key, val] of Object.entries(progress)) {
        if (key.startsWith('_')) continue;
        if (val && val.lastUpdated) {
          if (!newest || new Date(val.lastUpdated) > new Date(newest.lastUpdated)) {
            const [tId, cId] = key.split('_');
            newest = {
              trackId: tId,
              courseId: cId,
              moduleId: val.activeModuleId,
              lastUpdated: val.lastUpdated,
            };
          }
        }
      }

      if (newest && !isBannerDismissed) {
        const isSameModule =
          newest.trackId === trackId &&
          newest.courseId === courseId &&
          newest.moduleId === moduleId;
        if (!isSameModule) {
          setResumeSession(newest);
          setIsResumeBannerVisible(true);
        }
      }
    } else {
      setCompletedSteps([]);
    }
  }, [trackId, courseId, moduleId, isBannerDismissed]);

  // Update progress in local storage (and Drive if connected) whenever module or completed steps change
  useEffect(() => {
    if (isProgressLoaded && moduleId && activeStepIndex !== -1) {
      const token = getAccessToken();
      const shouldSyncDrive = Boolean(driveFileId || (token && token !== 'valid-token'));
      const syncProgress = async () => {
        if (shouldSyncDrive) {
          setSyncStatus('syncing');
        }
        try {
          await saveCourseProgress(trackId, courseId, moduleId, completedSteps);
          if (shouldSyncDrive) {
            setSyncStatus('synced');
          }
        } catch (err) {
          console.error('Failed to save progress:', err);
          if (shouldSyncDrive) {
            setSyncStatus('error');
          }
        }
      };
      syncProgress();
    }
  }, [isProgressLoaded, driveFileId, trackId, courseId, moduleId, completedSteps, activeStepIndex]);

  const handleRetrySync = async () => {
    const token = getAccessToken();
    const shouldSyncDrive = Boolean(driveFileId || (token && token !== 'valid-token'));
    if (!shouldSyncDrive || !moduleId) return;
    setSyncStatus('syncing');
    try {
      await saveCourseProgress(trackId, courseId, moduleId, completedSteps);
      setSyncStatus('synced');
    } catch (err) {
      setSyncStatus('error');
    }
  };

  const handleResetProgress = async () => {
    const storageKey = 'agy_local_progress';
    try {
      const localProgress = JSON.parse(localStorage.getItem(storageKey) || '{}');
      delete localProgress[`${trackId}_${courseId}`];
      localStorage.setItem(storageKey, JSON.stringify(localProgress));
    } catch (e) {
      console.error(e);
    }
    try {
      await saveCourseProgress(trackId, courseId, moduleId || '', []);
    } catch (err) {
      console.error(err);
    }
    setCompletedSteps([]);
  };

  const handleToggleComplete = async (index, e) => {
    e.stopPropagation();

    const targetStep = courseSteps[index];
    const questions = extractQuizQuestions(targetStep?.blocks);
    const hasQuiz = questions && questions.length > 0;

    if (!completedSteps.includes(index) && index === activeStepIndex && hasQuiz && !activeStepQuizPassed) {
      alert('Comprehension check required. Please pass the module quiz first.');
      return;
    }

    const updated = completedSteps.includes(index)
      ? completedSteps.filter(i => i !== index)
      : [...completedSteps, index].sort((a, b) => a - b);

    setCompletedSteps(updated);
    try {
      await saveCourseProgress(trackId, courseId, moduleId || '', updated);
    } catch (err) {
      console.error(err);
    }
  };

  const markAllCompleted = () => {
    const allIndices = courseSteps.map((_, i) => i);
    setCompletedSteps(allIndices);
    const token = getAccessToken();
    const shouldSyncDrive = Boolean(driveFileId || (token && token !== 'valid-token'));
    saveCourseProgress(trackId, courseId, moduleId || '', allIndices)
      .catch(err => {
        console.error('Failed to save final course progress:', err);
        if (shouldSyncDrive) {
          setSyncStatus('error');
        }
      });
  };

  return {
    completedSteps,
    setCompletedSteps,
    syncStatus,
    resumeSession,
    isResumeBannerVisible,
    setIsResumeBannerVisible,
    isProgressLoaded,
    setIsProgressLoaded,
    hydrateProgress,
    handleRetrySync,
    handleResetProgress,
    handleToggleComplete,
    markAllCompleted,
  };
}
