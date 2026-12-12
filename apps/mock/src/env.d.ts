declare module "*.css";
declare module "*?worker&inline" {
  const WorkerCtor: new () => Worker;
  export default WorkerCtor;
}

declare const isBjLocalSeed: boolean;
declare const isBjLiveEnabled: boolean;
