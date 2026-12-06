import './blab-ai-sidebar-icon.css';

export function BlabAiSidebarIcon() {
  return (
    <svg className="blab-ai-sidebar-icon" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
      <g stroke="none">
        <rect width="32" height="32" rx="6.5" fill="#DCF3EE" />
        <path d="M7.3 15.4h17.4c2.2 5.9-2.2 11.5-8.7 11.5s-10.9-5.6-8.7-11.5Z" fill="#0C5957" />
        <path d="M9.2 15.3h13.6c1.6 4.6-1.9 9.4-6.8 9.4s-8.4-4.8-6.8-9.4Z" fill="#E6F7EF" />
        <path d="M6.7 13.6a10.7 10.7 0 0 1 7.2-6.2 2.12 2.12 0 0 1 4.2 0 10.7 10.7 0 0 1 7.2 6.2 1.5 1.5 0 0 1-.3 3c-5.9-.9-12.1-.9-18 0a1.5 1.5 0 0 1-.3-3Z" fill="#27A89B" />
        <path d="M23.1 10.6a10.7 10.7 0 0 1 2.2 3 1.5 1.5 0 0 1-.3 3 61 61 0 0 0-15.6-.3c6.5-.5 9.1-5 13.7-5.7Z" fill="#128B80" />
        <path d="m22.2 6.1.6-1.6m1.3 3 1.5-1.1m-.4 3.2 1.7-.4" fill="none" stroke="#F6CA51" strokeWidth="1.45" strokeLinecap="round" />

        <g className="blab-ai-eyes-idle" fill="#0C5957">
          <circle cx="12.9" cy="18.9" r="1.02" />
          <circle cx="19.1" cy="18.9" r="1.02" />
        </g>
        <g className="blab-ai-eyes-pose blab-ai-eyes-tall" fill="#0C5957">
          <rect x="11.9" y="17.5" width="2" height="3.6" rx="1" />
          <rect x="18.1" y="17.5" width="2" height="3.6" rx="1" />
        </g>
        <g className="blab-ai-eyes-pose blab-ai-eyes-side" fill="#0C5957">
          <circle cx="11.8" cy="18.4" r="1.18" />
          <circle cx="17.3" cy="19.6" r="1" />
        </g>
        <g className="blab-ai-eyes-pose blab-ai-eyes-happy" fill="none" stroke="#0C5957" strokeWidth="1.65" strokeLinecap="round">
          <path d="M11.4 19.8q1.5-2.5 3 0m3.2 0q1.5-2.5 3 0" />
        </g>
        <g className="blab-ai-eyes-pose blab-ai-eyes-up" fill="#0C5957">
          <ellipse cx="14.1" cy="18.65" rx="1.04" ry="0.94" />
          <ellipse cx="19.6" cy="17.95" rx="1.09" ry="0.83" transform="rotate(35 19.6 17.95)" />
        </g>
      </g>
    </svg>
  );
}
