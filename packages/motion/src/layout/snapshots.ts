import { flushJobs, LayoutJob } from "./flush"

let queue: LayoutJob[] = []

/**
 * Queues a layout animation to run, with every other one queued in the
 * same task, at the end of the task.
 */
export const queueLayoutJob = (job: LayoutJob) => {
    queue.push(job) === 1 && queueMicrotask(flushLayoutSnapshots)
}

/**
 * Runs the queued `animateLayout()` calls now: snapshots their elements,
 * runs their DOM updates and starts their animations (which otherwise
 * happens at the end of the task).
 */
export const flushLayoutSnapshots = () => {
    const jobs = queue
    queue = []
    jobs.length && flushJobs(jobs)
}
