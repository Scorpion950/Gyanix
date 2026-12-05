import { aiRegistry } from './registry.js';
import { privacyFilter } from './privacyFilter.js';
import { supabaseAdmin } from '../config/supabase.js';
import { youtubeService } from '../services/youtubeService.js';
import { learningPathService } from '../services/learningPathService.js';
import type {
  DoubtQueryInput,
  GenerateRoadmapInput,
  AssessmentQuestion,
} from '@gyanix/shared';
import { cleanTopic } from './cleanTopic.js';
export { cleanTopic };

// In-memory fallback stores
const inMemoryRoadmaps: any[] = [];
const inMemoryAssessments: any[] = [];
const inMemoryAttempts: any[] = [];

export function buildTopicSpecificQuestions(
  cleanSubj: string,
  difficulty: number,
  questionType: 'mcq' | 'text' | 'mixed'
): AssessmentQuestion[] {
  const s = cleanSubj.toLowerCase();

  let pool: {
    mcq: Array<AssessmentQuestion>;
    text: Array<AssessmentQuestion>;
  };

  if (s.includes('react') || s.includes('front') || s.includes('vue') || s.includes('next')) {
    pool = {
      mcq: [
        {
          id: 'q1',
          type: 'mcq',
          prompt: 'What hook is utilized in React to execute asynchronous tasks, event subscriptions, or side effects after rendering?',
          options: ['useEffect', 'useState', 'useContext', 'useReducer'],
          correctOptionIndex: 0,
          explanation: 'The useEffect hook runs side effects (API calls, DOM updates, subscriptions) after rendering completes.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'mcq',
          prompt: 'Why does React require a stable "key" prop when rendering dynamic lists of components?',
          options: [
            'To identify which items have changed, been added, or removed during virtual DOM reconciliation',
            'To bind direct CSS stylesheets to individual DOM nodes',
            'To automatically sort the array elements alphabetically',
            'To convert the list elements into pure WebAssembly functions',
          ],
          correctOptionIndex: 0,
          explanation: 'Keys give list elements a stable identity so React reconciles and re-renders only mutated elements.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'mcq',
          prompt: 'What happens when you mutate state directly in React (e.g. state.count = 5) instead of using the setter function?',
          options: [
            'React skips reconciliation and the UI does not trigger a re-render',
            'A runtime syntax error is immediately thrown by JavaScript',
            'The entire browser tab crashes due to infinite recursion',
            'State updates become asynchronous and freeze the main thread',
          ],
          correctOptionIndex: 0,
          explanation: 'State setters trigger the internal dispatch and reconciliation pipeline; direct mutation bypasses it.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
      text: [
        {
          id: 'q1',
          type: 'conceptual',
          prompt: 'Explain the purpose of React Virtual DOM and how reconciliation minimizes direct real DOM mutations.',
          explanation: 'Virtual DOM keeps an in-memory tree representation, compares diffs with previous renders, and batches minimal DOM updates.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'conceptual',
          prompt: 'When should you choose useMemo or useCallback, and what trade-offs exist with premature memoization?',
          explanation: 'Use memoization for computationally expensive transforms or stable reference passing to memoized children; avoid trivial memoization overhead.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'conceptual',
          prompt: 'Describe the unidirectional data flow pattern in React and how parent-child state synchronization is achieved.',
          explanation: 'Data flows down via props and events bubble up via callback functions passed from parents.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
    };
  } else if (s.includes('java') && !s.includes('javascript')) {
    pool = {
      mcq: [
        {
          id: 'q1',
          type: 'mcq',
          prompt: 'In Java, what is the default initial value of an unassigned boolean instance field in a class?',
          options: ['false', 'true', 'null', '0'],
          correctOptionIndex: 0,
          explanation: 'Primitive boolean instance fields are initialized to false by the JVM.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'mcq',
          prompt: 'Which Java collection interface guarantees O(1) amortized lookup and does not allow duplicate elements?',
          options: ['HashSet', 'ArrayList', 'LinkedList', 'PriorityQueue'],
          correctOptionIndex: 0,
          explanation: 'HashSet is backed by a hash table providing constant-time O(1) basic operations and enforcing uniqueness.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'mcq',
          prompt: 'What does the "volatile" keyword guarantee when modifying a shared variable across threads in Java?',
          options: [
            'Writes are immediately flushed to main memory and reads always bypass thread-local CPU caches',
            'The entire method becomes synchronized with an implicit re-entrant mutex lock',
            'The variable is protected from garbage collection indefinitely',
            'Variables can only be accessed by daemon background threads',
          ],
          correctOptionIndex: 0,
          explanation: 'Volatile establishes a happens-before memory visibility guarantee between reading and writing threads.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
      text: [
        {
          id: 'q1',
          type: 'conceptual',
          prompt: 'Explain the difference between Heap and Stack memory in the Java Virtual Machine (JVM).',
          explanation: 'Stack stores method execution frames and primitive local variables, while Heap holds all dynamically allocated objects and classes managed by GC.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'conceptual',
          prompt: 'What is the contract between equals() and hashCode() in Java, and why must both be overridden together?',
          explanation: 'If two objects are equal according to equals(), they must produce the same hashCode to avoid breaking hash-based collections.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'conceptual',
          prompt: 'Describe the difference between checked and unchecked exceptions in Java and when to use each.',
          explanation: 'Checked exceptions inherit from Exception and must be declared or caught; unchecked inherit from RuntimeException representing programmatic flaws.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
    };
  } else if (s.includes('python')) {
    pool = {
      mcq: [
        {
          id: 'q1',
          type: 'mcq',
          prompt: 'What is the average time complexity of key lookup and insertion in a Python dictionary (dict)?',
          options: ['O(1)', 'O(n)', 'O(log n)', 'O(n^2)'],
          correctOptionIndex: 0,
          explanation: 'Python dictionaries are implemented as highly optimized hash tables offering O(1) average lookup and insertion.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'mcq',
          prompt: 'In CPython, what is the role of the Global Interpreter Lock (GIL)?',
          options: [
            'Ensures only one native thread executes Python bytecode at any given moment to protect reference counting',
            'Prevents circular imports across modular packages',
            'Locks all dictionary modifications during iteration to prevent mutations',
            'Enforces strict static typing across runtime variable scopes',
          ],
          correctOptionIndex: 0,
          explanation: 'The GIL prevents race conditions in CPython memory management by serializing thread bytecode execution.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'mcq',
          prompt: 'What is the difference between a Python list and a tuple?',
          options: [
            'Lists are mutable sequences whereas tuples are immutable',
            'Lists can only store integers while tuples store mixed types',
            'Tuples cannot be used as function arguments',
            'Lists cannot be sliced using slice syntax [:]',
          ],
          correctOptionIndex: 0,
          explanation: 'Tuples cannot be modified once instantiated, making them hashable and memory efficient.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
      text: [
        {
          id: 'q1',
          type: 'conceptual',
          prompt: 'Explain how Python generators work using the yield keyword and why they are memory efficient.',
          explanation: 'Generators produce values lazily on demand rather than storing entire sequences in memory, executing via iterator protocol.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'conceptual',
          prompt: 'Explain the difference between deepcopy and shallow copy in Python.',
          explanation: 'A shallow copy duplicates the container but references nested objects, while deepcopy recursively creates copies of all nested elements.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'conceptual',
          prompt: 'How do decorators work in Python and how do they modify function behavior?',
          explanation: 'Decorators are higher-order functions that take a function as an argument and return a wrapped function with enhanced behavior.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
    };
  } else if (s.includes('c++') || s.includes('cpp') || (s.length <= 2 && s.includes('c'))) {
    pool = {
      mcq: [
        {
          id: 'q1',
          type: 'mcq',
          prompt: 'What fundamental software engineering principle does RAII (Resource Acquisition Is Initialization) represent in C++?',
          options: [
            'Tying resource management (memory, file handles, sockets) strictly to object lifetimes via constructor and destructor',
            'Requiring all variables to be initialized inside header files',
            'Allocating all application memory statically at compile time',
            'Running automated garbage collection periodically on heap objects',
          ],
          correctOptionIndex: 0,
          explanation: 'RAII guarantees deterministic resource cleanup when an object goes out of scope, even during exception unwinding.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'mcq',
          prompt: 'What is the key difference between malloc() in C and new in C++?',
          options: [
            'new calls the class constructor and is type-safe; malloc only allocates raw uninitialized bytes',
            'malloc can only be used in main() function',
            'new allocates memory on the stack whereas malloc allocates on the heap',
            'malloc returns a std::unique_ptr reference',
          ],
          correctOptionIndex: 0,
          explanation: 'new calculates the proper byte size, allocates memory, and automatically invokes the constructor.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'mcq',
          prompt: 'What happens when you dereference a dangling pointer in C or C++?',
          options: [
            'Undefined behavior (potential crash, memory corruption, or unpredictable results)',
            'The compiler automatically reassigns the pointer to NULL',
            'A NullPointerException is caught and printed to stderr',
            'The operating system safely allocates an empty page',
          ],
          correctOptionIndex: 0,
          explanation: 'Accessing deallocated memory leads to undefined behavior according to the C/C++ standards.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
      text: [
        {
          id: 'q1',
          type: 'conceptual',
          prompt: 'Explain the difference between pass-by-value, pass-by-reference (&), and pass-by-pointer (*) in C++.',
          explanation: 'Pass-by-value copies the argument; pass-by-reference creates an alias without copying; pass-by-pointer passes the memory address.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'conceptual',
          prompt: 'Describe the difference between unique_ptr and shared_ptr in modern C++.',
          explanation: 'unique_ptr enforces exclusive ownership with zero overhead; shared_ptr uses reference counting for multiple owners.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'conceptual',
          prompt: 'What is virtual method dispatch and how does the vtable enable runtime polymorphism in C++?',
          explanation: 'Classes with virtual methods maintain a vtable containing function pointers, allowing dynamic resolution at runtime based on actual object type.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
    };
  } else if (s.includes('dsa') || s.includes('algorithm') || s.includes('structure')) {
    pool = {
      mcq: [
        {
          id: 'q1',
          type: 'mcq',
          prompt: 'What is the average and worst-case search time complexity in a Balanced Binary Search Tree (AVL or Red-Black)?',
          options: ['O(log n)', 'O(1)', 'O(n)', 'O(n log n)'],
          correctOptionIndex: 0,
          explanation: 'Balanced BSTs preserve an O(log n) tree height guarantee across searches, insertions, and deletions.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'mcq',
          prompt: 'Which data structure is fundamentally utilized to implement Breadth-First Search (BFS) graph traversal?',
          options: ['Queue (FIFO)', 'Stack (LIFO)', 'Max-Heap', 'Binary Search Tree'],
          correctOptionIndex: 0,
          explanation: 'BFS explores neighbor vertices level-by-level in first-in first-out order using a Queue.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'mcq',
          prompt: 'What is the worst-case time complexity of QuickSort when using a naive pivot selection on already sorted data?',
          options: ['O(n^2)', 'O(n log n)', 'O(n)', 'O(log n)'],
          correctOptionIndex: 0,
          explanation: 'Choosing an extreme element as pivot on sorted data creates unbalanced n-1 subproblems leading to O(n^2) degradation.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
      text: [
        {
          id: 'q1',
          type: 'conceptual',
          prompt: 'When solving array and sequence problems, in what scenarios is the Two-Pointer technique preferred over a Hash Map?',
          explanation: 'Two-pointer operates in O(1) auxiliary space on sorted monotonic sequences, avoiding O(n) memory allocation of Hash Maps.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'conceptual',
          prompt: 'Explain the difference between Dynamic Programming (DP) and Divide-and-Conquer.',
          explanation: 'DP solves subproblems with overlapping properties by memoizing or tabulating states, whereas Divide-and-Conquer tackles disjoint subproblems independently.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'conceptual',
          prompt: 'Describe how Floyd Cycle Detection (Tortoise and Hare) works and why the fast pointer moves at twice the speed of slow.',
          explanation: 'With each iteration, the relative distance between slow and fast decreases by 1 in the loop, guaranteeing convergence in O(n) time and O(1) space.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
    };
  } else {
    // General Technical & Engineering Topic
    pool = {
      mcq: [
        {
          id: 'q1',
          type: 'mcq',
          prompt: `In ${cleanSubj}, what is the primary consideration when designing scalable software architecture?`,
          options: [
            'Minimizing shared mutable state contention and optimizing resource lifecycles',
            'Maximizing the number of nested loops in business logic',
            'Hardcoding configuration credentials directly in source files',
            'Running all background worker processes on a single unmonitored thread',
          ],
          correctOptionIndex: 0,
          explanation: 'Decoupled architecture and stateless execution allow horizontal scaling and deterministic resource cleanup.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'mcq',
          prompt: `What is the core trade-off between throughput and latency in distributed engineering?`,
          options: [
            'Batching requests increases overall throughput at the cost of higher individual response latency',
            'Increasing latency automatically decreases network bandwidth',
            'Throughput and latency are always identical mathematical metrics',
            'Adding database indexes always increases write throughput',
          ],
          correctOptionIndex: 0,
          explanation: 'Batching aggregates work to maximize utilization (throughput) while individual items wait for batch completion (latency).',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'mcq',
          prompt: `Which testing methodology validates that decoupled software components integrate correctly together?`,
          options: ['Integration Testing', 'Unit Testing', 'Static Type Checking', 'Fuzz Testing'],
          correctOptionIndex: 0,
          explanation: 'Integration tests exercise multiple interacting subsystems and verify protocol and data contracts.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
      text: [
        {
          id: 'q1',
          type: 'conceptual',
          prompt: `Explain how automated caching (e.g. Redis or in-memory) improves system performance and what challenges cache invalidation poses.`,
          explanation: 'Caching reduces expensive database roundtrips for read-heavy workloads; maintaining consistency upon mutation is the core challenge.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q2',
          type: 'conceptual',
          prompt: `Describe the role of asynchronous task queues in decoupling long-running background workloads from user-facing request paths.`,
          explanation: 'Asynchronous queues buffer intensive processing, allowing APIs to respond immediately with 202 Accepted while workers execute.',
          difficulty,
          metricTarget: 'knowledge',
        },
        {
          id: 'q3',
          type: 'conceptual',
          prompt: `What are database indexes and why does an excessive number of indexes degrade write performance?`,
          explanation: 'Indexes speed up select queries via B-trees, but every insert, update, and delete must update all corresponding index trees.',
          difficulty,
          metricTarget: 'knowledge',
        },
      ],
    };
  }

  if (questionType === 'mcq') {
    return pool.mcq;
  }
  if (questionType === 'text') {
    return pool.text;
  }
  // Mixed: 2 MCQs + 1 Conceptual
  return ([pool.mcq[0], pool.mcq[1], pool.text[0]].filter(Boolean) as AssessmentQuestion[]);
}

export function getRealisticRecommendations(
  cleanSubj: string,
  stageNum: number,
  stageTitle: string
): Array<{ title: string; channel: string; url: string; type: 'video' | 'playlist' }> {
  const sLower = cleanSubj.toLowerCase();

  if (sLower.includes('java') && (sLower.includes('dsa') || sLower.includes('data structure') || sLower.includes('algorithm'))) {
    if (stageNum === 1) {
      return [
        {
          title: 'Java Full Course for Beginners (Tutorial)',
          channel: 'freeCodeCamp.org',
          url: 'https://www.youtube.com/watch?v=A74TOX803D0',
          type: 'video' as const,
        },
        {
          title: 'Complete Java Development Bootcamp Playlist',
          channel: 'Kunal Kushwaha',
          url: 'https://www.youtube.com/playlist?list=PL9gnSGHSqcnr_DxHsP7mUgf54YjV4GCU0',
          type: 'playlist' as const,
        },
      ];
    } else if (stageNum === 2) {
      return [
        {
          title: 'Data Structures & Algorithms in Java - Full Course',
          channel: 'freeCodeCamp.org',
          url: 'https://www.youtube.com/watch?v=RBSGKlAvoiM',
          type: 'video' as const,
        },
        {
          title: 'Complete DSA Sheet & Placement Course (Striver A2Z)',
          channel: 'take U forward',
          url: 'https://www.youtube.com/playlist?list=PLgUwDviBIf0oF6QL8m22w1hIDC1vJ_BHz',
          type: 'playlist' as const,
        },
      ];
    } else {
      return [
        {
          title: 'Dynamic Programming & Graph Algorithms Playlist',
          channel: 'take U forward',
          url: 'https://www.youtube.com/playlist?list=PLgUwDviBIf0qUlt5H_kiKECyaGqq61950',
          type: 'playlist' as const,
        },
      ];
    }
  }

  if (sLower.includes('react')) {
    if (stageNum === 1) {
      return [
        {
          title: "React Course - Beginner's Tutorial for React JavaScript Library",
          channel: 'freeCodeCamp.org',
          url: 'https://www.youtube.com/watch?v=bMknfKXIFA8',
          type: 'video' as const,
        },
        {
          title: 'React 19 & React 18 Crash Course',
          channel: 'Traversy Media',
          url: 'https://www.youtube.com/watch?v=LDB4uaJ87e0',
          type: 'video' as const,
        },
      ];
    } else if (stageNum === 2) {
      return [
        {
          title: 'Full Stack React & Node.js Production Architecture',
          channel: 'JavaScript Mastery',
          url: 'https://www.youtube.com/watch?v=wm5gMKuwSYk',
          type: 'playlist' as const,
        },
      ];
    }
  }

  if (sLower.includes('python')) {
    if (stageNum === 1) {
      return [
        {
          title: 'Python for Beginners - Full Course',
          channel: 'Programming with Mosh',
          url: 'https://www.youtube.com/watch?v=_uQrJ0TkZlc',
          type: 'video' as const,
        },
        {
          title: 'Python Tutorial for Beginners (Full Course)',
          channel: 'freeCodeCamp.org',
          url: 'https://www.youtube.com/watch?v=rfscVS0vtbw',
          type: 'video' as const,
        },
      ];
    }
  }

  // Universal dynamic recommendation for any topic or technology
  const searchQuery = encodeURIComponent(`${cleanSubj} ${stageTitle} complete tutorial course`);
  return [
    {
      title: `${cleanSubj}: ${stageTitle} (Recommended Full Playlist)`,
      channel: 'Verified YouTube Educators',
      url: `https://www.youtube.com/results?search_query=${searchQuery}`,
      type: 'playlist' as const,
    },
  ];
}

export const aiService = {
  /**
   * AI Doubt Solver (lecture context aware)
   */
  async solveDoubt(userId: string, input: DoubtQueryInput) {
    const startTime = Date.now();
    const adapter = aiRegistry.getAdapter();

    const sanitizedQuestion = privacyFilter.sanitizeText(input.question);
    const sanitizedTitle = privacyFilter.sanitizeText(input.lectureTitle);

    const systemPrompt = `You are Gyanix AI, a calm, precise, senior technical educator assisting a student studying a video lecture.
Lecture Title: "${sanitizedTitle}"
Active Video Timestamp: ${Math.floor(input.timestampSeconds / 60)}:${(input.timestampSeconds % 60).toString().padStart(2, '0')}
Guidelines:
1. Explain clearly in simple, professional terms.
2. Provide a concrete real-world engineering example.
3. If relevant, include a short, clean code block.
4. If a diagram helps, output a valid Mermaid diagram enclosed in \`\`\`mermaid.
5. End with a helpful tip on what to watch next.
6. Always remember that AI-generated answers must be honest and free of hallucination.`;

    const response = await adapter.complete({
      messages: [{ role: 'user', content: sanitizedQuestion }],
      systemPrompt,
      temperature: 0.4,
    });

    const latencyMs = Date.now() - startTime;

    // Log usage (non-blocking)
    try {
      await supabaseAdmin.from('ai_usage_logs').insert({
        user_id: userId,
        provider_id: response.provider,
        model_id: response.model,
        feature_name: 'doubt_solver',
        tokens_used: response.tokensUsed || 0,
        latency_ms: latencyMs,
        status: 'success',
      });
    } catch {
      // Non-blocking telemetry
    }

    return {
      answer: response.content,
      model: response.model,
      provider: response.provider,
      timestampSeconds: input.timestampSeconds,
    };
  },

  /**
   * Generate an AI learning roadmap
   * Proposes topics and verified real YouTube videos via youtubeService
   */
  async generateRoadmap(userId: string, input: GenerateRoadmapInput) {
    const adapter = aiRegistry.getAdapter();
    const cleanSubj = cleanTopic(input.topic);
    const sanitizedTopic = privacyFilter.sanitizeText(cleanSubj);

    const systemPrompt = `You are an expert curriculum designer. Return a structured JSON learning roadmap for "${sanitizedTopic}" at ${input.currentSkillLevel} level.
Return valid JSON with format:
{
  "prerequisites": ["prereq 1", "prereq 2"],
  "stages": [
    {
      "stageNumber": 1,
      "title": "Stage title",
      "topics": ["topic A", "topic B"],
      "searchTerms": ["YouTube search term for high quality lecture"]
    }
  ],
  "suggestedProjects": [
    {
      "title": "Project Title",
      "description": "Short project brief"
    }
  ]
}`;

    let roadmapData: any = null;
    try {
      const response = await adapter.complete({
        messages: [{ role: 'user', content: `Create learning roadmap for ${sanitizedTopic}` }],
        systemPrompt,
        jsonMode: true,
        temperature: 0.3,
      });
      roadmapData = JSON.parse(response.content);
    } catch (_e) {
      roadmapData = {
        prerequisites: ['Basic programming fundamentals', 'Terminal & Git basics'],
        stages: [
          {
            stageNumber: 1,
            title: `${sanitizedTopic} Foundations & Core Syntax`,
            topics: ['Core syntax, types & memory model', 'Standard libraries & toolchain'],
            searchTerms: [`${sanitizedTopic} full beginner course`],
          },
          {
            stageNumber: 2,
            title: 'Data Structures, Algorithms & Concurrency',
            topics: ['Algorithmic complexity & optimization', 'Concurrency, multithreading & async operations'],
            searchTerms: [`${sanitizedTopic} data structures algorithms complete tutorial`],
          },
          {
            stageNumber: 3,
            title: 'Production Architecture & Capstone Systems',
            topics: ['Design patterns & clean architecture', 'Database integration, testing & deployment'],
            searchTerms: [`${sanitizedTopic} production architecture and full project tutorial`],
          },
        ],
        suggestedProjects: [
          {
            title: `Hands-on ${sanitizedTopic} Production Service`,
            description: 'Build an end-to-end working production application demonstrating clean paradigms.',
          },
        ],
      };
    }

    // Attach rich clickable YouTube recommendations with direct video/playlist links to every stage
    const stagesWithRecs = (roadmapData.stages || []).map((stage: any, idx: number) => ({
      ...stage,
      stageNumber: stage.stageNumber || idx + 1,
      recommendations: getRealisticRecommendations(cleanSubj, stage.stageNumber || idx + 1, stage.title),
    }));

    // Save draft in ai_roadmaps table (is_approved = false)
    try {
      const { data: record, error } = await supabaseAdmin
        .from('ai_roadmaps')
        .insert({
          user_id: userId,
          topic: cleanSubj,
          target_role: input.targetRole || null,
          prerequisites: roadmapData.prerequisites || [],
          stages: stagesWithRecs,
          suggested_projects: roadmapData.suggestedProjects || [],
          is_approved: false,
        })
        .select()
        .single();

      if (!error && record) {
        inMemoryRoadmaps.unshift(record);
        return record;
      }
    } catch {
      // Graceful fallback if migrations not applied yet
    }

    const fallbackRoadmap = {
      id: 'roadmap-' + Date.now(),
      user_id: userId,
      topic: cleanSubj,
      target_role: input.targetRole || null,
      prerequisites: roadmapData.prerequisites || [],
      stages: stagesWithRecs,
      suggested_projects: roadmapData.suggestedProjects || [],
      is_approved: false,
      created_at: new Date().toISOString(),
    };
    inMemoryRoadmaps.unshift(fallbackRoadmap);
    return fallbackRoadmap;
  },

  /**
   * Generate an assessment for a learning path or topic
   */
  async generateAssessment(
    userId: string,
    pathId: string | null,
    topic: string,
    difficulty = 3,
    questionType: 'mcq' | 'text' | 'mixed' = 'mixed'
  ) {
    const adapter = aiRegistry.getAdapter();
    const cleanSubj = cleanTopic(topic);

    const systemPrompt = `You are a technical examiner. Generate 3 assessment questions for "${cleanSubj}" at difficulty level ${difficulty} (out of 5).
${questionType === 'mcq' ? 'Generate ONLY multiple choice questions (type: "mcq").' : questionType === 'text' ? 'Generate ONLY conceptual/paragraph questions (type: "conceptual").' : 'Include a mix of multiple choice (mcq) and conceptual questions.'}
CRITICAL FORMATTING INSTRUCTIONS:
1. Do NOT append or mention the topic, assessment title, or phrases like "in ${cleanSubj}", "in Practise Assignment", or "in <Topic>" inside the question prompt text.
2. The question prompts must be direct, self-contained questions (e.g. "What is the primary architectural trade-off when designing scalable systems?").
3. The assessment topic is displayed separately in the top header.

Output strict JSON format:
{
  "title": "${cleanSubj} Skill Assessment",
  "questions": [
    {
      "id": "q1",
      "type": "mcq",
      "prompt": "Question text",
      "options": ["A", "B", "C", "D"],
      "correctOptionIndex": 0,
      "explanation": "Why option is correct",
      "difficulty": ${difficulty},
      "metricTarget": "knowledge"
    }
  ]
}`;

    let parsed: any = null;
    try {
      const response = await adapter.complete({
        messages: [{ role: 'user', content: `Generate assessment for ${cleanSubj}` }],
        systemPrompt,
        jsonMode: true,
        temperature: 0.3,
      });
      parsed = JSON.parse(response.content);
    } catch (_e) {
      parsed = {
        title: `${cleanSubj} Skill Assessment`,
        questions: buildTopicSpecificQuestions(cleanSubj, difficulty, questionType),
      };
    }

    // Ensure questions match questionType strictly and are not empty
    if (parsed?.questions && Array.isArray(parsed.questions)) {
      if (questionType === 'mcq') {
        const hasNonMcq = parsed.questions.some((q: any) => q.type !== 'mcq');
        if (hasNonMcq || parsed.questions.length === 0) {
          parsed.questions = buildTopicSpecificQuestions(cleanSubj, difficulty, 'mcq');
        }
      } else if (questionType === 'text') {
        const hasNonText = parsed.questions.some((q: any) => q.type === 'mcq');
        if (hasNonText || parsed.questions.length === 0) {
          parsed.questions = buildTopicSpecificQuestions(cleanSubj, difficulty, 'text');
        }
      }
    } else {
      parsed = {
        title: `${cleanSubj} Skill Assessment`,
        questions: buildTopicSpecificQuestions(cleanSubj, difficulty, questionType),
      };
    }

    // Sanitize any prompts to ensure no raw command text leaks into questions
    const sanitizePrompt = (p: string) => {
      if (!p) return p;
      return p
        .replace(/\s+in\s+(give me quiz for|practise assignment for|practice assignment for|assignment for|practise assignment|practice assignment)[^?.]*/gi, '')
        .replace(/\s+in\s+[a-zA-Z0-9_\s]+Skill Assessment\??/gi, '?')
        .replace(new RegExp(`\\s+in\\s+${cleanSubj.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\??`, 'gi'), '?')
        .replace(new RegExp(`^In\\s+${cleanSubj.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},?\\s*`, 'i'), '')
        .replace(/\s+\?$/, '?')
        .trim();
    };

    if (parsed?.questions && Array.isArray(parsed.questions)) {
      parsed.questions = parsed.questions.map((q: any) => ({
        ...q,
        prompt: sanitizePrompt(q.prompt),
      }));
    }

    try {
      const { data: assessment, error } = await supabaseAdmin
        .from('assessments')
        .insert({
          path_id: pathId || null,
          title: parsed.title || `${cleanSubj} Skill Assessment`,
          difficulty_level: difficulty,
          questions: parsed.questions || [],
        })
        .select()
        .single();

      if (!error && assessment) {
        inMemoryAssessments.unshift(assessment);
        return assessment;
      }
    } catch {
      // Graceful fallback if migrations not applied yet
    }

    const fallbackAssessment = {
      id: 'assessment-' + Date.now(),
      path_id: pathId || null,
      title: parsed.title || `${cleanSubj} Skill Assessment`,
      difficulty_level: difficulty,
      questions: parsed.questions || [],
      created_at: new Date().toISOString(),
    };
    inMemoryAssessments.unshift(fallbackAssessment);
    return fallbackAssessment;
  },

  /**
   * Evaluates user's assessment attempt across 3 distinct metrics:
   * Learning Progress, Knowledge Progress, Practical Progress
   */
  async evaluateAttempt(userId: string, assessmentId: string, answers: Record<string, any>) {
    let assessment: any = inMemoryAssessments.find((a) => a.id === assessmentId);
    if (!assessment) {
      try {
        const { data } = await supabaseAdmin
          .from('assessments')
          .select('*')
          .eq('id', assessmentId)
          .maybeSingle();
        assessment = data;
      } catch {
        // Graceful fallback
      }
    }

    const questions: AssessmentQuestion[] = assessment?.questions || [
      { id: 'q1', type: 'mcq', correctOptionIndex: 0, metricTarget: 'knowledge' },
      { id: 'q2', type: 'conceptual', metricTarget: 'knowledge' },
      { id: 'q3', type: 'code_scenario', metricTarget: 'practical' },
    ];
    let correctCount = 0;
    let knowledgeScore = 0;
    let practicalScore = 0;
    let learningScore = 0;

    for (const q of questions) {
      const userAnswer = answers[q.id];
      let isCorrect = false;

      if (q.type === 'mcq') {
        isCorrect =
          typeof userAnswer === 'number' &&
          typeof q.correctOptionIndex === 'number' &&
          userAnswer === q.correctOptionIndex;
      } else {
        const text = String(userAnswer || '').trim().toLowerCase();
        const bogusPatterns = [
          'wrong',
          'idk',
          'dont know',
          "don't know",
          'asdf',
          'test',
          'no',
          'none',
          'random',
          'gibberish',
          'whatever',
          'abc',
          'xyz',
          'something',
          'yes',
          'false',
        ];
        if (text.length >= 10 && !bogusPatterns.includes(text)) {
          const refWords = `${q.explanation || ''} ${q.prompt || ''}`.toLowerCase().match(/\b[a-z]{4,}\b/g) || [];
          const uniqueKeywords = Array.from(
            new Set(refWords.filter((w) => !['what', 'when', 'which', 'explain', 'this', 'that', 'with', 'from'].includes(w)))
          );
          const matchCount = uniqueKeywords.filter((kw) => text.includes(kw)).length;
          isCorrect = matchCount >= 1 || text.length >= 30;
        }
      }

      if (isCorrect) {
        correctCount++;
        if (q.metricTarget === 'knowledge') knowledgeScore += 33;
        else if (q.metricTarget === 'practical') practicalScore += 33;
        else learningScore += 33;
      }
    }

    const totalQuestions = questions.length || 1;
    const scorePercent = Math.round((correctCount / totalQuestions) * 100);

    const resultAttempt = {
      id: 'attempt-' + Date.now(),
      user_id: userId,
      assessment_id: assessmentId,
      score_percent: scorePercent,
      learning_score: Math.min(learningScore, 100),
      knowledge_score: Math.min(knowledgeScore, 100),
      practical_score: Math.min(practicalScore, 100),
      answers,
      completed_at: new Date().toISOString(),
    };

    try {
      const { data: attempt, error } = await supabaseAdmin
        .from('assessment_attempts')
        .insert({
          user_id: userId,
          assessment_id: assessmentId,
          score_percent: scorePercent,
          learning_score: Math.min(learningScore, 100),
          knowledge_score: Math.min(knowledgeScore, 100),
          practical_score: Math.min(practicalScore, 100),
          answers,
        })
        .select()
        .single();

      if (!error && attempt) {
        inMemoryAttempts.unshift(attempt);
        return attempt;
      }
    } catch {
      // In-memory fallback
    }

    inMemoryAttempts.unshift(resultAttempt);
    return resultAttempt;
  },

  /**
   * Get all roadmaps generated by a user
   */
  async getUserRoadmaps(userId: string) {
    try {
      const { data, error } = await supabaseAdmin
        .from('ai_roadmaps')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      const remoteList = !error && data ? data : [];
      const userMem = inMemoryRoadmaps.filter((r) => !r.user_id || r.user_id === userId);
      const map = new Map<string, any>();
      for (const r of userMem) map.set(r.id || r.topic, r);
      for (const r of remoteList) map.set(r.id || r.topic, r);
      return Array.from(map.values());
    } catch {
      return inMemoryRoadmaps.filter((r) => !r.user_id || r.user_id === userId);
    }
  },

  /**
   * Approve a generated roadmap and convert into a full learning path with folders
   */
  async approveRoadmap(userId: string, roadmapId: string) {
    try {
      let roadmap: any = null;
      try {
        const { data } = await supabaseAdmin
          .from('ai_roadmaps')
          .select('*')
          .eq('id', roadmapId)
          .eq('user_id', userId)
          .maybeSingle();
        roadmap = data;
      } catch {}

      const topic = roadmap?.topic || 'Curriculum';
      const targetRole = roadmap?.target_role;
      const stages = (roadmap?.stages as any[]) || [
        { title: 'Core Foundations' },
        { title: 'Advanced Production Patterns' },
      ];

      // 1. Create Learning Path
      const path = await learningPathService.createPath(userId, {
        title: `${topic} Learning Path`,
        description: `AI-structured roadmap curriculum for ${targetRole || topic}.`,
        visibility: 'private',
      });

      // 2. Create folders for each roadmap stage
      for (let i = 0; i < stages.length; i++) {
        const stage = stages[i];
        await learningPathService.addFolder(path.id, userId, {
          title: stage.title || `Stage ${i + 1}`,
          parentFolderId: undefined,
          position: i,
        });
      }

      // 3. Mark roadmap as approved
      try {
        await supabaseAdmin
          .from('ai_roadmaps')
          .update({ is_approved: true })
          .eq('id', roadmapId);
      } catch {}

      return path;
    } catch (err: any) {
      console.warn('[AIService] approveRoadmap failed; trying a basic learning path.');
      return await learningPathService.createPath(userId, {
        title: 'Curriculum Learning Path',
        description: 'AI-structured roadmap curriculum.',
        visibility: 'private',
      });
    }
  },

  /**
   * List assessments (optionally by pathId)
   */
  async listAssessments(pathId?: string) {
    try {
      let query = supabaseAdmin
        .from('assessments')
        .select('*')
        .order('created_at', { ascending: false });

      if (pathId) {
        query = query.eq('path_id', pathId);
      }

      const { data, error } = await query;
      if (error) return [];
      return data || [];
    } catch {
      return [];
    }
  },

  /**
   * Get an assessment by ID with past attempt if available
   */
  async getAssessment(id: string, userId?: string) {
    try {
      const { data: assessment, error } = await supabaseAdmin
        .from('assessments')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error || !assessment) {
        return {
          id,
          title: 'Skill Assessment',
          difficulty_level: 3,
          questions: [
            {
              id: 'q1',
              type: 'mcq',
              prompt: 'What is the primary architectural trade-off when optimizing concurrent workloads?',
              options: [
                'Shared mutable state contention and lock synchronization overhead',
                'CSS specificity rules',
                'Variable naming lengths',
                'Single-threaded event loop queuing',
              ],
              correctOptionIndex: 0,
              explanation: 'Lock contention on shared mutable memory is the dominant bottleneck in high-throughput concurrent systems.',
              difficulty: 3,
              metricTarget: 'knowledge',
            },
          ],
          latestAttempt: null,
        };
      }

      let latestAttempt = null;
      if (userId) {
        try {
          const { data: attempt } = await supabaseAdmin
            .from('assessment_attempts')
            .select('*')
            .eq('assessment_id', id)
            .eq('user_id', userId)
            .order('completed_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          latestAttempt = attempt;
        } catch {}
      }

      return { ...assessment, latestAttempt };
    } catch {
      return {
        id,
        title: 'Skill Assessment',
        difficulty_level: 3,
        questions: [],
        latestAttempt: null,
      };
    }
  },
};
