import { useState, useEffect } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import * as Tabs from '@radix-ui/react-tabs';
import {
  Play,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Clock,
  Sparkles,
  ShieldAlert,
  Loader2,
  Pause,
} from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { CodeEditor } from '@/components/editor/CodeEditor.tsx';
import { Markdown } from '@/components/ui/Markdown.tsx';
import { executeJavaScript, type ExecutionResult } from '@/lib/sandboxedRunner.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { toast } from 'sonner';

interface Problem {
  id: string;
  title: string;
  slug: string;
  description: string;
  difficulty: number;
  category: string;
  starter_templates: Record<string, string>;
  test_cases: Array<{ input: string; expected: string }>;
  hints: string[];
  solution_guide?: string;
}

export const PRACTICE_LANGUAGES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'python', label: 'Python' },
  { id: 'java', label: 'Java' },
  { id: 'cpp', label: 'C++' },
  { id: 'c', label: 'C' },
] as const;

export type PracticeLanguage = (typeof PRACTICE_LANGUAGES)[number]['id'];

const apiRoot = (import.meta.env['VITE_API_URL'] || '/api').replace(/\/$/, '');

export function ProblemSolvingWorkspace() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { session } = useAuthStore();

  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState<PracticeLanguage>('javascript');
  const [codeMap, setCodeMap] = useState<Record<string, string>>({});
  const [code, setCode] = useState('');
  const [activeTab, setActiveTab] = useState<'description' | 'hints' | 'ai'>('description');

  // Timer
  const [secondsSpent, setSecondsSpent] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(true);

  // Execution & Submissions
  const [isRunning, setIsRunning] = useState(false);
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [executionError, setExecutionError] = useState('');

  // Progressive 4-Step AI Assistant
  const [aiStep, setAiStep] = useState<1 | 2 | 3 | 4>(1);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponses, setAiResponses] = useState<Record<number, string>>({});
  const [showSolutionConfirmed, setShowSolutionConfirmed] = useState(false);

  useEffect(() => {
    if (slug) {
      loadProblem(slug);
    }
  }, [slug]);

  // Stopwatch interval
  useEffect(() => {
    let interval: any = null;
    if (isTimerRunning) {
      interval = setInterval(() => {
        setSecondsSpent((s) => s + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isTimerRunning]);

  const getStarterTemplate = (prob: Problem, targetLang: PracticeLanguage) => {
    if (prob.starter_templates?.[targetLang]) {
      return prob.starter_templates[targetLang];
    }
    const fnName = prob.slug.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (targetLang === 'python') {
      if (prob.slug === 'two-sum') {
        return `def twoSum(nums, target):\n    seen = {}\n    for i, num in enumerate(nums):\n        diff = target - num\n        if diff in seen:\n            return [seen[diff], i]\n        seen[num] = i\n    return []\n`;
      }
      return `def ${fnName}(*args):\n    # Write your ${prob.title} solution\n    pass\n`;
    }
    if (targetLang === 'java') {
      if (prob.slug === 'two-sum') {
        return `import java.util.*;\n\nclass Solution {\n    public int[] twoSum(int[] nums, int target) {\n        Map<Integer, Integer> map = new HashMap<>();\n        for (int i = 0; i < nums.length; i++) {\n            int complement = target - nums[i];\n            if (map.containsKey(complement)) {\n                return new int[] { map.get(complement), i };\n            }\n            map.put(nums[i], i);\n        }\n        return new int[0];\n    }\n}\n`;
      }
      return `import java.util.*;\n\nclass Solution {\n    // Solution for ${prob.title}\n}\n`;
    }
    if (targetLang === 'cpp') {
      if (prob.slug === 'two-sum') {
        return `#include <iostream>\n#include <vector>\n#include <unordered_map>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<int> twoSum(vector<int>& nums, int target) {\n        unordered_map<int, int> map;\n        for (int i = 0; i < nums.size(); i++) {\n            int complement = target - nums[i];\n            if (map.find(complement) != map.end()) {\n                return {map[complement], i};\n            }\n            map[nums[i]] = i;\n        }\n        return {};\n    }\n};\n`;
      }
      return `#include <iostream>\n#include <vector>\n#include <unordered_map>\nusing namespace std;\n\nclass Solution {\npublic:\n    // Solution for ${prob.title}\n};\n`;
    }
    if (targetLang === 'c') {
      return `#include <stdio.h>\n#include <stdlib.h>\n#include <stdbool.h>\n\n// Solution for ${prob.title}\n`;
    }
    return prob.starter_templates?.['javascript'] || '// Write your solution here\n';
  };

  const handleLanguageChange = (newLang: PracticeLanguage) => {
    if (newLang === language) return;
    setCodeMap((prev) => ({ ...prev, [language]: code }));
    setLanguage(newLang);
    if (codeMap[newLang] !== undefined) {
      setCode(codeMap[newLang]);
    } else if (problem) {
      setCode(getStarterTemplate(problem, newLang));
    }
    setExecutionResult(null);
    setExecutionError('');
  };

  const loadProblem = async (problemSlug: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${apiRoot}/coding/problems/${problemSlug}`);
      const data = await res.json();
      if (data.success && data.data) {
        setProblem(data.data);
        const starter = getStarterTemplate(data.data, language);
        setCode(starter);
      } else {
        toast.error('Problem not found');
      }
    } catch {
      toast.error('Failed to load problem');
    } finally {
      setLoading(false);
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleRunTests = async () => {
    if (!problem?.test_cases.length || isRunning || isSubmitting) return;
    setExecutionError('');
    setIsRunning(true);
    try {
      if (language === 'javascript') {
        const result = await executeJavaScript(code, problem.test_cases || []);
        setExecutionResult(result);
        if (result.status === 'passed') {
          toast.success(`Passed all ${result.totalTests} test cases!`);
        } else if (result.status === 'failed') {
          toast.error(`Passed ${result.passedTests}/${result.totalTests} test cases.`);
        } else {
          toast.error(result.errorMessage || 'Execution encountered an error.');
        }
      } else {
        toast.info(
          'This problem provides browser tests for JavaScript. Run other languages in Code Playground and record your result in DSA Practice.',
        );
      }
    } catch (error) {
      setExecutionError(error instanceof Error ? error.message : 'Execution error');
    } finally {
      setIsRunning(false);
    }
  };

  const handleSubmitSolution = async () => {
    if (!problem?.test_cases.length || isRunning || isSubmitting) return;
    setExecutionError('');
    setIsSubmitting(true);
    try {
      // 1. Run tests first
      let result: ExecutionResult;
      if (language === 'javascript') {
        result = await executeJavaScript(code, problem.test_cases || []);
      } else {
        toast.info(
          'Record practice for this language in DSA Practice after running your solution.',
        );
        return;
      }
      setExecutionResult(result);

      // 2. Submit to backend
      const res = await fetch(`${apiRoot}/coding/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          problemId: problem.id,
          language,
          code,
          executionTimeMs: result.executionTimeMs,
          passedTests: result.passedTests,
          totalTests: result.totalTests,
          status: result.status,
          stdout: result.stdout,
          errorMessage: result.errorMessage,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Submission failed');
      }

      if (result.status === 'passed') {
        setIsTimerRunning(false);
        // Local browser checks are self-reported practice results.
        toast.success('Browser test result saved.');
      } else {
        toast.error('Submission saved. Keep trying to pass all tests!');
      }
    } catch (error) {
      setExecutionError(error instanceof Error ? error.message : 'Failed to submit solution');
    } finally {
      setIsSubmitting(false);
    }
  };

  const requestAiStep = async (step: 1 | 2 | 3 | 4) => {
    if (!problem || aiLoading) return;
    if (step === 4 && !showSolutionConfirmed) {
      return;
    }

    setAiStep(step);
    if (aiResponses[step]) return; // already cached

    setAiLoading(true);
    try {
      const res = await fetch(`${apiRoot}/coding/assist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          problemTitle: problem.title,
          problemDescription: problem.description,
          userCode: code,
          language,
          step,
          errorMessage: executionResult?.errorMessage || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'AI assist failed');
      }

      setAiResponses((prev) => ({ ...prev, [step]: data.data.content }));
    } catch (err: any) {
      toast.error(err.message || 'Error communicating with AI assistant');
    } finally {
      setAiLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  if (!problem) {
    return (
      <div className="p-8 text-center text-text-muted">
        <p>Problem could not be found.</p>
        <Button onClick={() => navigate('/practice')} className="mt-4">
          Back to Practice Tracker
        </Button>
      </div>
    );
  }

  const getDifficultyDots = (level: number) => {
    const full = '●'.repeat(level);
    const empty = '○'.repeat(Math.max(0, 5 - level));
    const labels = ['', 'Easy', 'Medium', 'Hard', 'Very Hard', 'Expert'];
    return `${full}${empty} ${labels[level] || ''}`;
  };

  return (
    <div className="workspace-page dsa-workspace">
      {/* Top Header Bar */}
      <header className="workspace-page-header dsa-header">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/practice')}
            className="text-xs text-text-secondary"
          >
            ← Practice
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1>{problem.title}</h1>
              <span className="text-xs font-mono text-text-muted">
                {getDifficultyDots(problem.difficulty)}
              </span>
            </div>
          </div>
        </div>

        <div className="dsa-actions">
          {/* Language Selector Dropdown */}
          <div className="relative">
            <select
              aria-label="Programming language"
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value as PracticeLanguage)}
              className="workspace-select appearance-none pr-8"
            >
              {PRACTICE_LANGUAGES.map((lang) => (
                <option key={lang.id} value={lang.id} className="bg-surface text-text">
                  {lang.label}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-text-muted">
              <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20">
                <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
              </svg>
            </div>
          </div>

          <div className="inline-flex h-10 items-center gap-2 rounded-control border border-border bg-surface px-3 font-mono text-sm">
            <Clock className="w-3.5 h-3.5 text-text-muted" />
            <span className="tabular-nums font-semibold text-text">
              {formatTimer(secondsSpent)}
            </span>
            <button
              onClick={() => setIsTimerRunning(!isTimerRunning)}
              className="grid h-8 w-8 place-items-center rounded-control text-text-muted hover:bg-surface-subtle hover:text-text"
              aria-label={isTimerRunning ? 'Pause timer' : 'Resume timer'}
              title={isTimerRunning ? 'Pause Timer' : 'Resume Timer'}
            >
              {isTimerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRunTests}
            disabled={
              isRunning || isSubmitting || language !== 'javascript' || !problem.test_cases.length
            }
            className="text-xs"
          >
            {isRunning ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 mr-1.5 fill-current" />
            )}
            Run Tests
          </Button>

          <Button
            size="sm"
            onClick={handleSubmitSolution}
            disabled={
              isSubmitting || isRunning || language !== 'javascript' || !problem.test_cases.length
            }
            className="text-sm"
          >
            {isSubmitting ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
            )}
            Submit Solution
          </Button>
        </div>
      </header>
      {language !== 'javascript' && (
        <p className="text-sm text-text-secondary" role="status">
          This problem runs JavaScript tests in the browser. Use the{' '}
          <Link className="font-medium text-primary underline" to="/code">
            Code Playground
          </Link>{' '}
          for {PRACTICE_LANGUAGES.find((item) => item.id === language)?.label} execution, then log
          your result in DSA Practice.
        </p>
      )}

      {/* Split Workspace: Left (Problem / AI) + Right (Editor / Tests) */}
      <div className="dsa-columns">
        {/* Left Column (5 cols): Description / Hints / 4-Step AI */}
        <Tabs.Root
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as typeof activeTab)}
          className="dsa-problem rounded-card border border-border bg-surface shadow-card"
        >
          <Tabs.List className="dsa-tabs" aria-label="Problem workspace">
            <Tabs.Trigger value="description">Problem Description</Tabs.Trigger>
            <Tabs.Trigger value="hints">Hints ({problem.hints.length})</Tabs.Trigger>
            <Tabs.Trigger value="ai">
              <Sparkles size={14} /> AI Assistant
            </Tabs.Trigger>
          </Tabs.List>
          <div className="dsa-problem-content">
            <Tabs.Content value="description" className="space-y-4">
              <Markdown text={problem.description} />

              {/* Example Test Cases */}
              {problem.test_cases && problem.test_cases.length > 0 && (
                <div className="space-y-2 border-t border-border pt-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                    Examples
                  </span>
                  {problem.test_cases.map((tc, idx) => (
                    <div
                      key={idx}
                      className="space-y-2 rounded-control border border-border bg-surface-subtle p-3"
                    >
                      <div>
                        <strong className="text-xs text-text-secondary">Input</strong>
                        <pre className="overflow-auto text-xs">{tc.input}</pre>
                      </div>
                      <div>
                        <strong className="text-xs text-text-secondary">Expected output</strong>
                        <pre className="overflow-auto text-xs">{tc.expected}</pre>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Tabs.Content>
            <Tabs.Content value="hints" className="space-y-3">
              {problem.hints && problem.hints.length > 0 ? (
                problem.hints.map((hint, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-lg border border-border bg-surface-subtle space-y-1"
                  >
                    <span className="font-semibold text-text text-xs flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-warning" />
                      Hint {idx + 1}
                    </span>
                    <Markdown text={hint} className="text-text-secondary" />
                  </div>
                ))
              ) : (
                <p className="text-text-muted">No hints available for this problem.</p>
              )}
            </Tabs.Content>
            <Tabs.Content value="ai" className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => requestAiStep(1)}
                  className={`py-2 px-1 text-center rounded border text-[11px] font-semibold transition-all ${
                    aiStep === 1
                      ? 'border-ai bg-ai/10 text-ai'
                      : 'border-border bg-surface text-text-muted hover:border-text-secondary'
                  }`}
                >
                  1. Error Analysis
                </button>
                <button
                  onClick={() => requestAiStep(2)}
                  className={`py-2 px-1 text-center rounded border text-[11px] font-semibold transition-all ${
                    aiStep === 2
                      ? 'border-ai bg-ai/10 text-ai'
                      : 'border-border bg-surface text-text-muted hover:border-text-secondary'
                  }`}
                >
                  2. Edge Hint
                </button>
                <button
                  onClick={() => requestAiStep(3)}
                  className={`py-2 px-1 text-center rounded border text-[11px] font-semibold transition-all ${
                    aiStep === 3
                      ? 'border-ai bg-ai/10 text-ai'
                      : 'border-border bg-surface text-text-muted hover:border-text-secondary'
                  }`}
                >
                  3. Approaches
                </button>
                <button
                  onClick={() => {
                    if (!showSolutionConfirmed) {
                      setAiStep(4);
                      setShowSolutionConfirmed(true);
                    } else {
                      requestAiStep(4);
                    }
                  }}
                  className={`py-2 px-1 text-center rounded border text-[11px] font-semibold transition-all ${
                    aiStep === 4
                      ? 'border-ai bg-ai/10 text-ai'
                      : 'border-border bg-surface text-text-muted hover:border-text-secondary'
                  }`}
                >
                  4. Full Solution
                </button>
              </div>

              {/* Step 4 Confirmation gate */}
              {aiStep === 4 && !aiResponses[4] && showSolutionConfirmed && (
                <div className="p-4 rounded-xl border border-warning/30 bg-warning/5 space-y-2 text-center">
                  <ShieldAlert className="w-6 h-6 text-warning mx-auto" />
                  <p className="text-xs font-semibold text-text">Reveal Complete Code Solution?</p>
                  <p className="text-[11px] text-text-secondary">
                    Checking the solution prematurely reduces retained problem-solving progress.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => requestAiStep(4)}
                    className="bg-warning text-white text-xs mt-2"
                  >
                    Confirm and Reveal Solution
                  </Button>
                </div>
              )}

              {/* Response area */}
              {aiLoading ? (
                <div className="flex items-center justify-center p-8 text-ai">
                  <Loader2 className="w-5 h-5 animate-spin mr-2" />
                  <span className="text-xs">
                    Analyzing code and synthesizing pedagogical guidance...
                  </span>
                </div>
              ) : (
                aiResponses[aiStep] && (
                  <Markdown
                    text={aiResponses[aiStep]}
                    className="rounded-card border border-border bg-surface-subtle p-4"
                  />
                )
              )}
            </Tabs.Content>
          </div>
        </Tabs.Root>

        {/* Right Column (7 cols): Code Editor + Test Results Console */}
        <div className="min-w-0 space-y-4">
          <CodeEditor
            value={code}
            onChange={setCode}
            language={language}
            minHeight="clamp(280px, 53dvh, 620px)"
            onRun={handleRunTests}
          />

          {/* Test Case Execution Output Panel */}
          <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5" />
                Test Verification Results
              </span>

              {executionResult && (
                <span className="font-mono text-xs text-text-secondary">
                  Ran in {executionResult.executionTimeMs}ms
                </span>
              )}
            </div>

            {executionError && (
              <p role="alert" className="text-sm text-danger">
                {executionError}
              </p>
            )}

            {executionResult ? (
              <div className="space-y-2">
                {executionResult.testResults.map((tr, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border text-xs font-mono grid gap-2 [overflow-wrap:anywhere] ${
                      tr.passed
                        ? 'border-success/30 bg-success/5 text-success'
                        : 'border-danger/30 bg-danger/5 text-danger'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {tr.passed ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        Case {idx + 1}: input {tr.input}
                      </span>
                    </div>
                    <div className="text-[11px] text-text-secondary">
                      {tr.passed ? (
                        <span>Expected & got: {tr.expected}</span>
                      ) : (
                        <span>
                          Expected: {tr.expected} | Got: {tr.actual || tr.error}
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                {executionResult.errorMessage && (
                  <p className="break-words text-sm text-danger" role="status">
                    {executionResult.errorMessage}
                  </p>
                )}
                {executionResult.stdout && (
                  <div className="p-3 rounded-lg bg-[#0B0E14] text-[#A6AFC3] font-mono text-[11px] overflow-auto">
                    <span className="text-[10px] text-[#8089A0] block mb-1">Standard Output:</span>
                    <pre>{executionResult.stdout}</pre>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-text-muted py-4 text-center">
                {problem.test_cases.length
                  ? 'Run tests to see results here.'
                  : 'This problem has no runnable test cases.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Terminal(props: any) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </svg>
  );
}
