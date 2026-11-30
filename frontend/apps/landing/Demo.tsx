import * as Tabs from '@radix-ui/react-tabs';
import { useLayoutEffect } from 'react';
import styles from './Demo.module.css';

type DemoStep = {
  id: string;
  title: string;
  description: string;
  image: { src: string; alt: string; width: number; height: number };
};

export function readDemoSteps(fallback: HTMLElement): DemoStep[] {
  return Array.from(fallback.querySelectorAll('figure'), figure => {
    const image = figure.querySelector('img');
    const title = figure.querySelector('h3')?.textContent;
    const description = figure.querySelector('figcaption p')?.textContent;
    if (!figure.dataset.step || !image || !title || !description) {
      throw new Error('Landing demo step is incomplete');
    }

    return {
      id: figure.dataset.step,
      title,
      description,
      image: { src: image.src, alt: image.alt, width: Number(image.getAttribute('width')), height: Number(image.getAttribute('height')) }
    };
  });
}

export function Demo({ steps, fallback }: { steps: DemoStep[]; fallback: HTMLElement }) {
  useLayoutEffect(() => {
    fallback.hidden = true;
    return () => { fallback.hidden = false; };
  }, [fallback]);

  return (
    <Tabs.Root defaultValue={steps[0]?.id}>
      <Tabs.List className={styles.steps} aria-label="點餐示範步驟">
        {steps.map(step => (
          <Tabs.Trigger className={styles.step} value={step.id} key={step.id}>
            {step.title}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {steps.map(step => (
        <Tabs.Content className={styles.panel} value={step.id} key={step.id}>
          <img {...step.image} loading="lazy" decoding="async" />
          <div className={styles.caption}>
            <span className={styles.label}>示範畫面</span>
            <h3>{step.title}</h3>
            <p>{step.description}</p>
          </div>
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
