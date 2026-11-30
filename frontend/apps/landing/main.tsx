import { createRoot } from 'react-dom/client';
import { Demo, readDemoSteps } from './Demo';
import { Workflow } from './Workflow';

const fallback = document.getElementById('demo-fallback');
const demo = document.getElementById('demo-interactive');
if (fallback && demo) {
  const steps = readDemoSteps(fallback);
  if (steps.length === 3) createRoot(demo).render(<Demo steps={steps} fallback={fallback} />);
}

const workflow = document.getElementById('how-it-works');
const stage = document.getElementById('iso-workflow-stage');
const toggle = document.getElementById('iso-motion-toggle');
if (workflow && stage && toggle instanceof HTMLButtonElement && 'IntersectionObserver' in window) {
  const controller = document.createElement('div');
  workflow.append(controller);
  createRoot(controller).render(<Workflow section={workflow} stage={stage} toggle={toggle} />);
}

const hero = document.getElementById('hero-main-cta');
const contact = document.getElementById('contact-main-cta');
const sticky = document.getElementById('sticky-contact');
if (hero && contact && sticky && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(() => {
    const heroPassed = hero.getBoundingClientRect().bottom <= 0;
    const contactReached = contact.getBoundingClientRect().top < window.innerHeight;
    sticky.hidden = !heroPassed || contactReached;
  });
  observer.observe(hero);
  observer.observe(contact);
}
