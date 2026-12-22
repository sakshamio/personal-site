// All copy lives here. The mutator cannot reach this file -- that separation is
// the reason the hourly operation is safe to run unattended.
//
// This module is also served to the browser, because the client recomputes the
// stylesheet with the very same code the server uses -- one implementation of
// the clamps and the contrast floor, not two that can drift. So it must not
// assume Node: `process` does not exist in a browser.

const env = (typeof process !== 'undefined' && process.env) || {};

export const ME = {
  name: 'Saksham Gupta',
  role: 'Senior AI Engineer',
  where: 'Los Angeles, CA',
  email: 'gupta.saksham98@gmail.com',
  github: 'https://github.com/sakshamio',
  site: 'https://embedding.one',
  // The phone number is deliberately NOT in this file. This repository is
  // public and a number committed here is scraped just as readily as one
  // rendered on the page -- keeping it out of the source is the only version of
  // "off by default" that actually holds. Set PHONE and SHOW_PHONE=1 in the
  // environment to publish it.
  phone: env.PHONE || '',
  showPhone: env.SHOW_PHONE === '1' && Boolean(env.PHONE),
};

export const INTRO = [
  `I build systems that have to survive contact with reality: agentic workflows over millions of documents under latency SLAs by day, and by night simulators and reinforcement-learning environments where the reward is checked by an oracle rather than judged by a model.`,
  `Most of what is below runs on one NVIDIA DGX Spark under a desk in Los Angeles. This website is on Railway, but it phones that machine every hour and lets it redecorate.`,
];

export const PROJECTS = [
  {
    id: 'hpc-sim',
    name: 'HPC Cluster Simulator',
    motif: 'column',
    tag: 'simulation · PDES · React Flow',
    url: 'https://github.com/sakshamio/hpc-sim',
    blurb: `A drag-and-drop, gamified training environment for building and operating GPU clusters. Trainees design a cluster, run workloads against it, break it, and learn why it broke.`,
    detail: `Built around a custom conservative parallel-discrete-event core with seven coupled in-process engines — workload, scheduler, compute, fabric, storage, thermal and failure. Upstream simulators (Slurm, Astra-sim, Batsim/SimGrid) are used as offline validation oracles rather than live dependencies, so the runtime stays fast and self-contained. The fabric model is calibrated against Astra-sim, and the training model is checked against NVIDIA's published results from Hopper to GB300; a 15-concept pedagogy catalog annotates every scheduling decision with what happened, why, and how it maps to real machines.`,
    facts: [
      ['Core', 'Conservative PDES, 7 coupled engines'],
      ['Hardware', '15 accelerators, A100 to Vera Rubin, TPU and Trainium'],
      ['Scheduling', 'FCFS, EASY-backfill, fairshare, topology-aware'],
      ['Failures', 'MTBF Poisson, SDC, slow NIC, BMC hang, CRAC loss'],
      ['Front end', 'React Flow canvas + react-three-fiber rack theatre'],
    ],
  },
  {
    id: 'immortal-daemon',
    name: 'The Immortal Daemon',
    motif: 'eros',
    tag: 'reinforcement learning · chaos · GRPO',
    url: 'https://github.com/sakshamio/immortal-daemon',
    blurb: `An RL environment where the agent must keep a realistic cloud application alive while chaos batters it — and every reward is machine-verifiable, not judged by a model.`,
    detail: `The application is an e-commerce checkout service running a saga against an AWS-compatible backend. A fault injector escalates through process kills, resource pressure, backend outages, network partitions and clock skew; the agent restarts, scales, drains, degrades and fails over to keep orders flowing. After each episode an invariant oracle reconstructs ground truth and asserts what a checkout system may never violate: no oversell, no double-charge, no lost orders, no money without goods, full fulfilment recovery. An agent that serves fast garbage fails the oracle.`,
    facts: [
      ['Substrate', 'CubeSandbox microVMs on GB10'],
      ['Fork cost', '~92 ms boot · ~230 ms snapshot · 16 clones in ~470 ms'],
      ['Cloud', 'fakecloud — 19 MB Rust AWS emulator, ~47 MB RAM'],
      ['Training', 'GRPO with group-relative advantages over identical forks'],
    ],
  },
  {
    id: 'modernbert',
    name: 'legal-financial-modernbert-150m',
    motif: 'herodotos',
    tag: 'pretraining from scratch · Matryoshka embeddings',
    url: 'https://github.com/sakshamio/legal-financial-modernbert-150m',
    blurb: `A 150M-parameter ModernBERT encoder trained from random init — no pretrained checkpoint, no distillation — on public legal and financial documents, then turned into a Matryoshka embedding model whose vectors truncate without retraining.`,
    detail: `124 GB of deduplicated corpus becomes 25.79B tokens, 80% legal and financial against 20% FineWeb-Edu, under a 50,368-token vocabulary carrying 156 domain tokens. The stage-1 plan is 271,000 steps to 71B tokens — 475 tokens per parameter — at roughly 28,400 tok/s in bf16 with sparse prediction and full torch.compile. The dedup pass is a Go program doing 604 MB/s, 24× the Python reference. All of it on a single desk-side GB10.`,
    facts: [
      ['Params', '149.7M, ModernBERT-base geometry, random init'],
      ['Corpus', '124 GB deduplicated → 25.79B tokens'],
      ['Schedule', '271k steps → 71B tokens → 2.76 epochs'],
      ['Hub', 'sakshamio/legal-financial-modernbert-150m'],
    ],
    note: 'No checkpoint is published yet: the Hub repository holds the tokenizer, model config and training plan. No quality claims are made.',
  },
  {
    id: 'populace',
    name: 'Populace',
    motif: 'woman',
    tag: 'agent simulation · opinion dynamics · Go',
    url: 'https://github.com/sakshamio/Populace',
    blurb: `A world-scale persona simulation: grounded personas on a real globe living daily routines and reacting to events, with a language model authoring what each kind of person makes of the news and a Go engine doing the per-capita work.`,
    detail: `One million personas, 7.5 million social ties and 450 archetypes tick in about 13 ms. On top of the social graph sits a media layer — ranked feeds as a structurally different contagion channel from peer ties. Amplification is modelled as engagement raised to 1/(1+A), which over-samples the tail: at A=3.4 a story circulating among 0.1% of users takes 21% of feed slots. The result is not "everything spreads" but a critical mass that moves — at 1.2% seeding, 4.12% of the population without platforms and 99.91% with them.`,
    facts: [
      ['Scale', '1M personas · 7.5M ties · ~13 ms/tick'],
      ['Views', 'Globe, morphing equirectangular map, group chat'],
      ['Model path', 'Railway → Cloudflare Tunnel → gateway → Qwen4 on Basalt, on the Spark'],
      ['Live', 'populace-production.up.railway.app'],
    ],
  },
  {
    id: 'ai-labyrinth',
    name: 'AI Labyrinth',
    motif: 'lions',
    tag: 'defensive security · synthetic data · evaluation',
    url: 'https://github.com/sakshamio/ai-labyrinth',
    blurb: 'Can an AI agent tell when it has wandered into a decoy? I built two versions of the same application to find out.',
    detail: 'Both environments run locally with synthetic records. A gateway directs traffic between them, and the evaluation compares what an agent reports with where each record originated. I track ordinary visitors separately because diverting a legitimate user is its own failure.',
    facts: [
      ['Environment', 'Local application and decoy twin'],
      ['Evidence', 'Synthetic records with known origins'],
      ['Evaluation', 'False diversions, exposure and agent reports'],
    ],
  },
  {
    id: 'app-factory',
    name: 'App Factory',
    motif: 'capital',
    tag: 'generative software · simulation · browser tools',
    url: '/apps', action: 'Open App Factory',
    blurb: 'A dispatch about inference speed became a simulator for scheduling jobs. App Factory looks for a new experiment in the blog each day.',
    detail: 'The Spark shortlists articles using recent coverage and aggregate reader interest. A local model proposes a queue simulation or a weighted decision tool. The publisher checks the data and runs the same logic as the browser before linking an accepted tool back to its source article.',
    facts: [
      ['Cadence', 'One daily publication slot, Pacific time'],
      ['Workspaces', 'Queue simulations and decision matrices'],
      ['Data', 'Editable scenarios, local saves and JSON export'],
    ],
  },
  {
    id: 'slack-hermes',
    name: 'Slack × Hermes',
    motif: 'athlete',
    tag: 'agent orchestration · Slack · local inference',
    url: '/spark', action: 'Inside the Spark',
    blurb: 'I can ask for an app in Slack, close my laptop and follow the build in one thread while Hermes works on the Spark.',
    detail: 'Hermes handles conversation and routes longer requests to persistent task boards. A factory worker can build a standalone app, while a research worker gathers evidence. A separate reporter reads task progress and updates the Slack thread with milestones, questions and the final outcome.',
    facts: [
      ['Interface', 'Private Slack messages and threaded replies'],
      ['Coordination', 'Persistent Kanban cards and background workers'],
      ['Updates', 'Milestones, periodic check-ins and completion reports'],
    ],
  },
];

export const RESUME = {
  experience: [
    {
      role: 'Senior AI Engineer',
      org: 'TWG AI',
      place: 'Los Angeles, CA',
      when: 'September 2025 – Present',
      bullets: [
        'Driving GenAI innovation and business transformation, in association with Palantir, across industries — on a portfolio encompassing the LA Dodgers, Lakers, Guggenheim Investments, Group 1001 Insurance, Cadillac Formula 1, etc.',
        'Embedded with lawyers, investment bankers, and asset managers where I understand how they work, and design custom agentic workflows based on their needs.',
        'Working on pushing the limits of agentic capabilities, scaling to hundreds of tools, long term memory, and agentic RAG/document understanding over millions of documents, all while maintaining latency SLAs.',
      ],
    },
    {
      role: 'Machine Learning Engineer',
      org: 'Deloitte',
      place: 'Los Angeles, CA',
      when: 'January 2024 – September 2025',
      bullets: [
        'Working with the Audit and Assurance group to help accelerate audit processes using generative AI applications. Implementing long term memory for chat agents, along with fine tuning using RL for more efficient function calling and tool usage.',
        "Deployed Deloitte's flagship GenAI chatbot for audit professionals — DARTbot / Research Assistant.",
        'Benchmarked LLM tools like Llamaindex, Langchain, etc. and vector DBs like Chroma, Milvus, Pinecone, etc. for production use cases.',
      ],
    },
    {
      role: 'AI Governance Machine Learning Engineer',
      org: 'nFactor Technologies',
      place: 'Remote',
      when: 'September 2023 – December 2023',
      bullets: [
        'As a founding ML engineer, I led the development of an AI/ML Governance platform that enables customers to use the latest LLM services/applications with the assurance of enterprise grade compliance and safety policies.',
        'Built and scaled RAG (Retrieval Augmented Generation) pipelines, along with spearheading AI safety research.',
        'Optimizing LLM inference and deployment using techniques like model pruning, quantization, and CUDA kernel optimizations.',
      ],
    },
    {
      role: 'Pharma Manufacturing Data Science Intern',
      org: 'Biogen',
      place: 'Durham, NC',
      when: 'June 2023 – August 2023',
      bullets: [
        'Deployed end-to-end pipeline for detecting contradictory statements (NLI) in clinical trial protocol documents using generative AI.',
      ],
    },
    {
      role: 'Data Science Associate Consultant',
      org: 'ZS Associates',
      place: 'Bangalore, India',
      when: 'August 2020 – August 2022',
      bullets: [
        'Led efforts in propensity modeling, market segmentation, and linear optimization for leading bio-pharma clients using EMR and insurance claims data; used explainable algorithms like SHAP, LIME to automate model output explanations from models like XGBoost, Random Forests; expanded project scope to cater to three varied drug portfolios.',
        'Designed nationwide transportation optimization platform using agent-based simulation for a premier Japanese pharma client, creating a solution for transport scenario simulation, using geo-spatial ML algorithms for optimal treatment center identification.',
      ],
    },
    {
      role: 'Product Engineering Intern',
      org: 'Stylumia Intelligence',
      place: 'Bangalore, India',
      when: 'February 2020 – June 2020',
      bullets: [
        'Applied deep learning for segmentation/attribute extraction from fashion image datasets and developed a data labeling tool for SMEs.',
      ],
    },
    {
      role: 'Technology Intern',
      org: 'American Express',
      place: 'Gurgaon, India',
      when: 'May 2018 – July 2018',
      bullets: [
        'Deep learning-based financial forecasting, integrating time-series ensemble methodologies to enhance forecasting accuracy.',
      ],
    },
  ],

  education: [
    {
      org: 'Indiana University – Purdue University, Indianapolis',
      degree: "Master's degree (MS), Applied Data Science",
      when: 'December 2023',
      gpa: 'GPA 3.96 / 4',
      bullets: [
        'Coursework: NLP, Biostatistics, Computer Vision, Quantum Computing, Remote Sensing, Database Design, Cloud Computing.',
        'Research Assistant: fine-tuning LLMs as part of a pipeline to extract adverse drug event data from clinical trial notes.',
        'Research Assistant: evaluating and improving gender/ethnicity based bias detection and mitigation algorithms to make LLMs safer.',
        'Research Assistant: designed and 3D-printed lab containers using Autodesk GenAI and constraint optimization tools — decreased wastage by 30%.',
        'Teaching Assistant: 2D Animation, Advanced 2D Animation, Motion Graphics.',
      ],
    },
    {
      org: 'Vellore Institute of Technology',
      degree: "Bachelor's degree (BS), Computer Science and Engineering",
      when: 'September 2020',
      gpa: 'GPA 3.8 / 4',
      bullets: [],
    },
  ],

  skills: [
    ['LLMs', 'Langchain, Llamaindex, MCP, Azure AI Foundry, AWS Bedrock, OpenAI Agent SDK'],
    ['Programming', 'Python, R, PySpark, Git, LaTeX, MATLAB, HTML, JavaScript, TypeScript'],
    ['Tools', 'Postgres, SQL, RESTful web services, Neo4j, Hadoop, MongoDB, Elasticsearch, Docker, Kubernetes, FastAPI, Django, Flask'],
    ['ML Engineering', 'MLFlow, Sagemaker, Kedro, BentoML, Dask, Airflow'],
    ['Scientific ML', 'Numpy, Pandas, Scikit-learn, Tensorflow, Pytorch, JAX, Huggingface, Scipy'],
    ['Visualization', 'Tableau, Plotly, Matplotlib, Seaborn, D3.js, Power BI, Alteryx, Streamlit, Gradio, Chainlit'],
    ['Other', 'Google Earth Engine, GitHub, Microsoft Office'],
    ['Languages', 'English (native), Hindi (native), German (intermediate), Russian (beginner)'],
  ],

  research: [
    'Worked with Lakera, a Zurich-based AI firm and the creators of the Gandalf challenge, as an AI safety evangelist.',
    'Participant in the Critical Code Studies Working Group (CCSWG’24), an online think tank for the exploration of code and digital culture.',
    'Participated in the International Workshop on Pattern Analysis and Applications, Indian Statistical Institute, Kolkata.',
    'Paper on Explainable ML accepted at the Frontiers of Intelligent Computing: Theory and Applications conference, NIT Surathkal.',
  ],
};
