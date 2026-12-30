/** 唯一公共入口：业务调用方无需持有底层快照、锁或计时任务。 */
export { type TrainingTiming, type OfflineTrainingState, TRAINING_CHECKPOINT_MS, offlineStateProblem, timingSeconds } from './offline/model';
export { bindOfflineWorkouts, cachedExercises, exerciseDirectory, trackExerciseDirectory, rememberExercises, rememberExerciseChange,
  useOfflineStatus, offlineRecoverySnapshot, isWorkoutUnavailable, localWorkout, denyLocalWorkout, rememberWorkouts } from './offline/storage';
export * from './offline/commands';
export { loadOfflineTraining, resetSyncBackoff, withRemoteTrainingLock, syncOfflineTraining, recoverOfflineTraining } from './offline/sync';
