export interface IdentitySlideDocument {
  readonly id: string;
}

export interface IdentitySlideEntry {
  readonly referenceId: string;
  readonly source: string;
  readonly slide: IdentitySlideDocument;
}

export interface IdentityProject {
  readonly slideEntries: readonly IdentitySlideEntry[];
}

export class ProjectIdentityError extends Error {
  constructor(public readonly issues: readonly string[]) {
    super(`Invalid slide identity: ${issues.join("; ")}`);
    this.name = "ProjectIdentityError";
  }
}

export function projectIdentityIssues(snapshot: IdentityProject): string[] {
  const issues: string[] = [];
  const referenceIds = new Set<string>();
  const documentIds = new Set<string>();
  for (const entry of snapshot.slideEntries) {
    if (referenceIds.has(entry.referenceId))
      issues.push(`Duplicate manifest slide reference: ${entry.referenceId}`);
    referenceIds.add(entry.referenceId);
    if (entry.slide.id !== entry.referenceId)
      issues.push(
        `Slide ${entry.source} declares id ${entry.slide.id}, expected ${entry.referenceId}`,
      );
    if (documentIds.has(entry.slide.id))
      issues.push(`Duplicate slide document id: ${entry.slide.id}`);
    documentIds.add(entry.slide.id);
  }
  return issues;
}

export function assertProjectIdentity(snapshot: IdentityProject): void {
  const issues = projectIdentityIssues(snapshot);
  if (issues.length) throw new ProjectIdentityError(issues);
}
