import os

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

# 접속 정보는 환경 변수에서 읽는다. 기본값은 로컬 개발용.
MONGODB_URL = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
MONGODB_DB_NAME = os.getenv("MONGODB_DB_NAME", "k8s_lab")


# MongoDB 클라이언트를 만든다. 연결은 첫 요청 때 맺어진다.
def create_mongo_client() -> AsyncMongoClient:
    return AsyncMongoClient(MONGODB_URL, tz_aware=True)


# 클라이언트에서 이 서비스의 DB를 꺼낸다.
def get_database(client: AsyncMongoClient) -> AsyncDatabase:
    return client[MONGODB_DB_NAME]
