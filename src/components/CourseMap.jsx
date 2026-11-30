import React from 'react';

export default function CourseMap({ courseTitle, courseSteps, completedSteps, onSelectModule }) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-main mb-6">Course Map: {courseTitle}</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {courseSteps.map((step, index) => {
          const isCompleted = completedSteps.includes(index);
          const isLocked = index > 0 && !completedSteps.includes(index - 1);
          return (
            <div
              key={step.id}
              className={`p-4 rounded-xl border transition-all ${
                isLocked ? 'border-border-main bg-panel' : 'border-border-main bg-muted hover:border-accent/40'
              }`}
            >
              <h2 className={`font-bold mb-2 ${isLocked ? 'text-text-muted' : 'text-accent-text'}`}>{step.title}</h2>
              <p className={`text-sm mb-4 ${isLocked ? 'text-text-muted opacity-60' : 'text-text-muted'}`}>
                {step.description || 'Module details'}
              </p>
              <button
                disabled={isLocked}
                onClick={() => onSelectModule(step.id)}
                className={`text-xs px-4 py-2 font-bold rounded-lg transition-all ${
                  isLocked
                    ? 'bg-muted text-gray-500 border border-border-main cursor-not-allowed opacity-50'
                    : 'bg-accent text-accent-fg hover:brightness-110 shadow-accent'
                }`}
              >
                {isCompleted ? 'Review Module' : 'Start Module'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
