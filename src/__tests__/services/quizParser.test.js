import { describe, it, expect } from 'vitest';
import { extractQuizQuestions, replaceQuizWithWidget } from '../../services/quizParser';

describe('quizParser', () => {
  it('parses Check Your Understanding, Final Assessment, and Knowledge Check headings into interactive_quiz blocks', () => {
    for (const heading of ['Check Your Understanding', 'Final Assessment', 'Knowledge Check']) {
      const blocks = [
        { type: 'h1', content: 'Summary' },
        { type: 'h3', content: heading },
        {
          type: 'p',
          content:
            'Question 1: Which command displays active quotas?\n- A) /changelog\n- B) /usage\n- C) /model\n- D) /config\n\nFeedback: Option B is correct. /usage displays real-time quotas.',
        },
        {
          type: 'p',
          content:
            'Question 2: Where are CLI settings stored?\n- A) ~/.gemini/antigravity-cli/settings.json\n- B) /etc/antigravity.conf\n- C) ~/.bashrc\n- D) /tmp/agy.yaml\n\nFeedback: Option A is correct. Settings live in settings.json.',
        },
      ];

      const questions = extractQuizQuestions(blocks);
      expect(questions).toHaveLength(2);
      expect(questions[0].correctIndex).toBe(1);
      expect(questions[1].correctIndex).toBe(0);

      const transformed = replaceQuizWithWidget(blocks);
      expect(transformed).toHaveLength(3);
      expect(transformed[2].type).toBe('interactive_quiz');
      expect(transformed[2].questions).toHaveLength(2);
    }
  });
});
