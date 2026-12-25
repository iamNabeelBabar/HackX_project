import Image from "next/image";
import Link from "next/link";
import localFont from "next/font/local";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ListOrdered,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import engine from "./knowledge-engine.png";
import styles from "./knowledge-engine.module.css";

const newsreader = localFont({
  src: "./fonts/newsreader-500-latin.woff2",
  weight: "500",
});

const features = [
  {
    title: "Your knowledge",
    description: "Connect documents and FAQs.",
    Icon: BookOpen,
  },
  {
    title: "Your rules",
    description: "Set boundaries for your agent.",
    Icon: ShieldCheck,
  },
  {
    title: "Human review",
    description: "Review unanswered questions.",
    Icon: UserRound,
  },
];

export default function Home() {
  return (
    <div className={styles.home}>
      <header>
        <div className={styles.bar}>
          <div className={styles.brand}>
            <Image src="/logo.jpg" width={44} height={44} alt="" />
            ShadowByte AI
          </div>
          <nav aria-label="Main">
            <a href="#features">Features</a>
            <button popoverTarget="process">How it works</button>
            <button popoverTarget="uses">Use cases</button>
          </nav>
          <div className={styles.account}>
            <Link href="/organization/sign-in">Sign in</Link>
            <Link href="/organization/sign-up">
              Get started <ArrowUpRight />
            </Link>
          </div>
        </div>
      </header>
      <main>
        <section className={styles.hero}>
          <div>
            <h1>
              <span className={newsreader.className}>
                You answer <em>once.</em>
              </span>
              <strong>Your AI</strong> takes it
              <br />
              from there.
            </h1>
            <p className={styles.description}>
              Your AI agent answers from your documents. When it needs help, it
              asks you. Approve an answer once and reuse it every time.
            </p>
            <div className={styles.actions}>
              <Link href="/organization/sign-up" className={styles.primary}>
                Create my AI agent <ArrowRight />
              </Link>
              <button popoverTarget="process">
                <ListOrdered />
                See how it works
              </button>
            </div>
          </div>
          <figure className={styles.example} id="chat-panel">
            <Image
              src={engine}
              alt="The admissions assistant reuses a deadline approved by the team to answer a student?s question about May 15."
              unoptimized
              preload
            />
            <button popoverTarget="example-text">
              <BookOpen aria-hidden="true" />
              Read example
            </button>
          </figure>
          <section
            id="example-text"
            popover="auto"
            aria-labelledby="example-title"
            className={styles.info}
          >
            <h2 id="example-title">Admissions example</h2>
            <p>
              <b>Knowledge base</b>
              <br />
              When do applications close?
              <br />
              Applications close on May 15.
              <br />
              <em>Approved by you</em>
            </p>
            <p>
              <b>Admissions Assistant</b>
              <br />
              What?s the application deadline?
              <br />
              May 15.
              <br />
              <em>Answered automatically</em>
            </p>
            <button
              className={styles.primary}
              popoverTarget="example-text"
              popoverTargetAction="hide"
            >
              Close
            </button>
          </section>
        </section>
        <section
          id="features"
          aria-label="Features"
          className={styles.features}
          tabIndex={-1}
        >
          <div>
            {features.map(({ title, description, Icon }) => (
              <article key={title}>
                <Icon aria-hidden="true" strokeWidth={1.7} />
                <div>
                  <h2>{title}</h2>
                  <p>{description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
      <section
        id="process"
        popover="auto"
        aria-labelledby="process-title"
        className={styles.info}
      >
        <h2 id="process-title">How it works</h2>
        <ol>
          <li>
            <b>Connect your knowledge.</b> Add documents and FAQs that your
            agent can use to answer questions.
          </li>
          <li>
            <b>Set your rules.</b> Decide which topics the agent can cover.
            Questions without a supported answer go to your team.
          </li>
          <li>
            <b>Review and reuse.</b> Your team writes and approves the missing
            answer. The agent can use it the next time someone asks.
          </li>
        </ol>
        <button
          className={styles.primary}
          popoverTarget="process"
          popoverTargetAction="hide"
        >
          Close
        </button>
      </section>
      <section
        id="uses"
        popover="auto"
        aria-labelledby="uses-title"
        className={styles.info}
      >
        <h2 id="uses-title">Use cases</h2>
        <p>
          Help employees find leave policies, guide new hires through
          onboarding, or answer customer questions from your product
          documentation.
        </p>
        <button
          className={styles.primary}
          popoverTarget="uses"
          popoverTargetAction="hide"
        >
          Close
        </button>
      </section>
    </div>
  );
}
