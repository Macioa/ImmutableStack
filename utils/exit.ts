// Commands end with main().catch(exitOnError), so a failure exits non-zero and scripts and CI see it
const exitOnError = (error: unknown) => {
  console.error(error);
  process.exit(1);
};

export { exitOnError };
